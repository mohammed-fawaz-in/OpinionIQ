"""
core.py - shared logic for OpinionIQ (training side).

The browser app (assets/engine.js) re-implements exactly this logic, and
train.py verifies that both give identical results.
"""
import re
import numpy as np
from sklearn.feature_extraction.text import ENGLISH_STOP_WORDS
from vaderSentiment.vaderSentiment import SentimentIntensityAnalyzer

# ---------------------------------------------------------------- constants
POS_T, NEG_T = 0.65, 0.35                      # verdict thresholds on the 0..1 score
MIXED = {"lo": 0.25, "hi": 0.80, "side": 0.12, "ratio": 0.5}  # "Mixed" = both VADER sides >= side, score in [lo, hi]
GUARD = {                                       # guardrails, see combine()
    "damp": 0.35, "damp_max_n": 2, "damp_ev": 0.05,
    "veto_w": 0.15, "veto_ev": 0.5, "veto_max_n": 6, "veto_dev": 0.3, "veto_free_n": 2,
}
NEGATORS = ["not", "no", "never", "cannot", "neither", "nor", "without", "hardly", "barely"]
_NEG = set(NEGATORS)
_CONTR = {"ca": "can", "wo": "will", "sha": "shall"}
TOKEN_RE = re.compile(r"[A-Za-z]+(?:'[A-Za-z]+)*|[^A-Za-z]+")

_sia = SentimentIntensityAnalyzer()
_lex = set(_sia.lexicon)
_EXTRA_STOP = (
    "im ive id ill youve youll youd youre theyre theyve theyll weve wed hes shes its thats whats heres "
    "theres lets whos wheres itll itd thatll wouldve couldve shouldve mightve mustve gonna wanna gotta "
    "dont cant wont isnt arent wasnt werent hasnt havent hadnt doesnt didnt couldnt wouldnt shouldnt "
    "aint u ur rt amp via"
).split()
STOP = sorted((set(ENGLISH_STOP_WORDS) - {w for w in ENGLISH_STOP_WORDS if w in _lex}) | set(_EXTRA_STOP))
_STOP = set(STOP)


def normalize_text(text):
    """Make curly apostrophes (phone keyboards) plain, so negation is recognised."""
    text = "" if text is None else str(text)
    return re.sub("[\u2018\u2019\u201B\u2032\u00B4`]", "'", text)


def featurize(text):
    """-> (feature_string, pieces, n_content). Words after a negator get a 'not_' prefix."""
    text = normalize_text(text)
    text = re.sub(r"https?://\S+|www\.\S+", " ", text)
    text = re.sub(r"@\w+", " ", text)
    text = text.replace("#", "")
    pieces, feats_all, neg_left, n_content = [], [], 0, 0
    for m in TOKEN_RE.finditer(text):
        s = m.group(0)
        if not ("A" <= s[0] <= "Z" or "a" <= s[0] <= "z"):
            if re.search(r"[.!?,;:\n]", s):
                neg_left = 0
            pieces.append({"text": s, "word": False, "feats": [], "content": False})
            continue
        low = s.lower()
        content = False
        if low.endswith("n't"):
            base = low[:-3]
            base = _CONTR.get(base, base)
            feats = [base, "not"]
            neg_left = 3
        elif low in _NEG:
            feats = [low]
            neg_left = 3
        else:
            low = low.replace("'", "")
            feats = ["not_" + low] if neg_left > 0 else [low]
            if neg_left > 0:
                neg_left -= 1
            content = low not in _STOP and len(low) >= 2
        if content:
            n_content += 1
        pieces.append({"text": s, "word": True, "feats": feats, "content": content})
        feats_all.extend(feats)
    return " ".join(feats_all), pieces, n_content


# ---------------------------------------------------------------- emotions
EMOTION_WORDS = {
    "Joy": "happy joy joyful love loved lovely wonderful amazing fantastic delight delighted delightful "
           "pleased glad thrilled excited exciting excellent great brilliant superb perfect awesome "
           "beautiful enjoy enjoyed fun best nice grateful thank thanks impressed impressive satisfied "
           "recommend favorite favourite cheerful blessed yay proud smile laugh".split(),
    "Anger": "angry anger furious outraged hate hated terrible awful horrible worst unacceptable "
             "frustrated frustrating rage livid annoyed annoying irritated mad fuming scam ripoff rude "
             "useless garbage trash stupid ridiculous pathetic disgraceful unprofessional".split(),
    "Sadness": "sad disappointed disappointing unhappy depressed miserable heartbroken regret sorry "
               "unfortunate upset lonely cry crying tears grief hurt miss missing lost hopeless poor".split(),
    "Fear": "afraid scared worried worry anxious terrified nervous concerned dread fear panic uneasy "
            "frightened scary risk risky unsafe danger dangerous threat nightmare".split(),
    "Surprise": "surprised surprise shocked shocking unexpected unbelievable astonishing wow incredible "
                "astounding stunning sudden whoa unreal omg amazed speechless".split(),
    "Disgust": "disgusting disgusted gross nasty repulsive revolting nauseating vile offensive filthy "
               "foul yuck rotten stale sickening spoiled".split(),
}
EMOTIONS = list(EMOTION_WORDS)
_EMO = {w: e for e, ws in EMOTION_WORDS.items() for w in ws}


def detect_emotions(text):
    text = normalize_text(text)
    counts = {e: 0 for e in EMOTIONS}
    words = re.findall(r"[a-z']+", text.lower())
    for i, w in enumerate(words):
        w = w.replace("'", "")
        emo = None
        for c in (w, w[:-1], w[:-2], w[:-3]):
            if len(c) >= 3 and c in _EMO:
                emo = _EMO[c]
                break
        if emo is None:
            continue
        if any(x in _NEG or x.endswith("n't") for x in words[max(0, i - 2):i]):
            continue
        counts[emo] += 1
    total = sum(counts.values())
    if total == 0:
        return {e: 0.0 for e in EMOTIONS}, "Neutral"
    return {e: round(100.0 * c / total, 1) for e, c in counts.items()}, max(counts, key=counts.get)


# ---------------------------------------------------------------- scoring
def combine(ml_p, comp, n_content, W):
    """Blend ML probability and VADER compound into one 0..1 score, with guardrails."""
    g = GUARD
    if n_content == 0:
        return 0.5                                   # nothing meaningful to judge
    dev = ml_p - 0.5
    w = W
    ev = abs(comp)
    if ev < g["damp_ev"] and n_content <= g["damp_max_n"]:
        dev *= g["damp"]                             # tiny text, no sentiment words: don't trust the model
    elif (ev >= g["veto_ev"] and dev * comp < 0 and n_content <= g["veto_max_n"]
          and (abs(dev) < g["veto_dev"] or n_content <= g["veto_free_n"])):
        w = g["veto_w"]                              # short text, strong lexicon signal, unsure model
    return w * (0.5 + dev) + (1 - w) * (comp + 1) / 2


def decide_label(score, v_pos, v_neg):
    if (MIXED["lo"] <= score <= MIXED["hi"] and v_pos >= MIXED["side"] and v_neg >= MIXED["side"]
            and min(v_pos, v_neg) >= MIXED["ratio"] * max(v_pos, v_neg)):       # balanced evidence on both sides
        return "Mixed"
    if score >= POS_T:
        return "Positive"
    if score <= NEG_T:
        return "Negative"
    return "Neutral"


def vader(text):
    return _sia.polarity_scores(normalize_text(text))


def reference_analyze(text, vec, clf, W):
    """Slow, readable reference used to verify the JavaScript engine."""
    feat, _, n = featurize(text)
    ml_p = float(clf.predict_proba(vec.transform([feat]))[0, 1])
    v = vader(text)
    score = combine(ml_p, v["compound"], n, W)
    emo, dom = detect_emotions(text)
    return {"ml_p": ml_p, "compound": v["compound"], "pos": v["pos"], "neg": v["neg"], "neu": v["neu"],
            "n_content": n, "score": score, "label": decide_label(score, v["pos"], v["neg"]),
            "emotions": emo, "dominant": dom}
