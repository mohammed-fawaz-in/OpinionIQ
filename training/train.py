"""
train.py - trains the OpinionIQ model and exports it for the browser.

Run:  python train.py            (writes ../assets/model.js and prints real, held-out metrics)
"""
import json
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (accuracy_score, precision_recall_fscore_support,
                             confusion_matrix, roc_auc_score, roc_curve)
from sklearn.model_selection import train_test_split

import core

HERE = Path(__file__).parent
OUT = HERE.parent / "assets" / "model.js"
SEED = 42
MAX_FEATURES = int(sys.argv[1]) if len(sys.argv) > 1 else 40000


def make_vec():
    return TfidfVectorizer(ngram_range=(1, 2), min_df=2, max_features=MAX_FEATURES, sublinear_tf=True)


def make_clf():
    return LogisticRegression(C=4.0, max_iter=3000, random_state=SEED)


def combine_all(ml, comp, n, W):
    return np.array([core.combine(a, b, c, W) for a, b, c in zip(ml, comp, n)])


def metrics(y, p):
    pred = (np.asarray(p) >= 0.5).astype(int)
    pr, rc, f1, _ = precision_recall_fscore_support(y, pred, average="macro", zero_division=0)
    return {"accuracy": float(accuracy_score(y, pred)), "precision": float(pr), "recall": float(rc),
            "f1": float(f1), "auc": float(roc_auc_score(y, p))}


def roc(y, p):
    fpr, tpr, _ = roc_curve(y, p)
    idx = np.unique(np.linspace(0, len(fpr) - 1, min(120, len(fpr))).astype(int))
    return {"fpr": [round(float(x), 4) for x in fpr[idx]], "tpr": [round(float(x), 4) for x in tpr[idx]]}


def main():
    t0 = time.time()
    df = pd.read_csv(HERE / "data" / "training_data.csv").dropna(subset=["text"]).reset_index(drop=True)
    feats = [core.featurize(t) for t in df["text"]]
    df["feat"] = [f[0] for f in feats]
    df["nc"] = [f[2] for f in feats]
    vs = [core.vader(t) for t in df["text"]]          # VADER needs no training, so scoring all rows leaks nothing
    df["comp"] = [v["compound"] for v in vs]
    df["vpos"] = [v["pos"] for v in vs]
    df["vneg"] = [v["neg"] for v in vs]
    print(f"features + VADER: {time.time() - t0:.0f}s | texts: {len(df)}")

    train_df, test_df = train_test_split(df, test_size=0.20, stratify=df["label"], random_state=SEED)
    train_df, test_df = train_df.reset_index(drop=True), test_df.reset_index(drop=True)

    # ---- 1) choose the ensemble weight on TRAINING data only
    fit_df, val_df = train_test_split(train_df, test_size=0.20, stratify=train_df["label"], random_state=7)
    v_i, c_i = make_vec(), make_clf()
    c_i.fit(v_i.fit_transform(fit_df["feat"]), fit_df["label"])
    ml_in = c_i.predict_proba(v_i.transform(val_df["feat"]))[:, 1]
    held = {}
    for src in sorted(train_df["source"].unique()):
        a, b = train_df[train_df["source"] != src], train_df[train_df["source"] == src]
        v2, c2 = make_vec(), make_clf()
        c2.fit(v2.fit_transform(a["feat"]), a["label"])
        held[src] = (b["label"].to_numpy(), c2.predict_proba(v2.transform(b["feat"]))[:, 1],
                     b["comp"].to_numpy(), b["nc"].to_numpy())

    def objective(W):
        ind = accuracy_score(val_df["label"], combine_all(ml_in, val_df["comp"], val_df["nc"], W) >= 0.5)
        cross = np.mean([accuracy_score(y, combine_all(m, c, n, W) >= 0.5) for y, m, c, n in held.values()])
        return 0.5 * ind + 0.5 * cross

    W = max([round(x, 2) for x in np.arange(0.0, 1.0001, 0.05)], key=objective)

    # ---- 2) final model on the full training split, then quantise the weights that will ship
    vec, clf = make_vec(), make_clf()
    clf.fit(vec.fit_transform(train_df["feat"]), train_df["label"])
    vec.idf_ = np.round(vec.idf_, 4)
    clf.coef_ = np.round(clf.coef_, 4)
    clf.intercept_ = np.round(clf.intercept_, 4)

    # ---- 3) evaluate the SHIPPED model once, on the untouched test split
    y = test_df["label"].to_numpy()
    ml = clf.predict_proba(vec.transform(test_df["feat"]))[:, 1]
    vd = (test_df["comp"].to_numpy() + 1) / 2
    ens = combine_all(ml, test_df["comp"], test_df["nc"], W)
    conf = (ens >= core.POS_T) | (ens <= core.NEG_T)
    lodo = {}
    for src, (yy, m, c, n) in held.items():
        e = combine_all(m, c, n, W)
        lodo[src] = {"Machine Learning": float(accuracy_score(yy, m >= .5)),
                     "VADER": float(accuracy_score(yy, (c + 1) / 2 >= .5)),
                     "Ensemble": float(accuracy_score(yy, e >= .5)), "n": int(len(yy))}
    labels = [core.decide_label(s, a, b) for s, a, b in zip(ens, test_df["vpos"], test_df["vneg"])]
    M = {
        "n_total": int(len(df)), "n_train": int(len(train_df)), "n_test": int(len(test_df)),
        "sources": {k: int(v) for k, v in df["source"].value_counts().items()},
        "weight": float(W),
        "models": {"VADER": metrics(y, vd), "Machine Learning": metrics(y, ml), "Ensemble": metrics(y, ens)},
        "confusion": confusion_matrix(y, (ens >= .5).astype(int)).tolist(),
        "roc": {"VADER": roc(y, vd), "Machine Learning": roc(y, ml), "Ensemble": roc(y, ens)},
        "per_source": {s: float(accuracy_score(y[(test_df["source"] == s).to_numpy()],
                                               ens[(test_df["source"] == s).to_numpy()] >= .5))
                       for s in sorted(test_df["source"].unique())},
        "lodo": lodo,
        "confident_coverage": float(conf.mean()),
        "confident_accuracy": float(accuracy_score(y[conf], ens[conf] >= .5)),
        "label_share": {k: round(labels.count(k) / len(labels), 4) for k in ("Positive", "Negative", "Neutral", "Mixed")},
        "max_features": MAX_FEATURES,
    }

    model = {
        "version": 1, "weight": float(W), "posT": core.POS_T, "negT": core.NEG_T,
        "mixed": core.MIXED, "guard": core.GUARD,
        "intercept": float(clf.intercept_[0]),
        "terms": list(vec.get_feature_names_out()),
        "idf": [round(float(x), 4) for x in vec.idf_],
        "coef": [round(float(x), 4) for x in clf.coef_[0]],
        "stop": core.STOP, "negators": core.NEGATORS,
        "emotions": core.EMOTION_WORDS,
        "metrics": M,
    }
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text("window.OPINIONIQ_MODEL=" + json.dumps(model, separators=(",", ":")) + ";", encoding="utf-8")

    # parity fixtures for the JS engine test
    sample = df.sample(1500, random_state=3)["text"].tolist() + [
        "I love you too", "you too", "hello", "you are stupid", "I don\u2019t love you", "Battery life is great, but the camera is really disappointing.",
        "", "   ", "😍😍😍", "NOT good!!!", "can't wait for tomorrow!", "The package arrived on Tuesday.", "WORST service EVER", "kinda sucks"]
    ref = []
    for t in sample:
        r = core.reference_analyze(t, vec, clf, W)
        ref.append(r)
    (HERE / "parity_fixture.json").write_text(json.dumps({"texts": sample, "ref": ref}), encoding="utf-8")

    e = M["models"]["Ensemble"]
    print(f"weight(ML)={W} | max_features={MAX_FEATURES} | vocab={len(model['terms'])} | model.js={OUT.stat().st_size / 1e6:.2f} MB")
    for k, m in M["models"].items():
        print(f"  {k:17s} acc={m['accuracy']:.4f} f1={m['f1']:.4f} auc={m['auc']:.4f}")
    print("  cross-domain (train on 2 sources, test on 3rd):", {k: (round(v['Machine Learning'], 3), round(v['VADER'], 3), round(v['Ensemble'], 3)) for k, v in lodo.items()})
    print(f"  confident: {M['confident_coverage']:.3f} coverage, {M['confident_accuracy']:.3f} accuracy | label share {M['label_share']}")
    print(f"done in {time.time() - t0:.0f}s")


if __name__ == "__main__":
    main()
