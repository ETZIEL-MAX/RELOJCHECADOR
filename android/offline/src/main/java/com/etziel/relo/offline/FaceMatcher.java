package com.etziel.relo.offline;

import java.util.List;

/** Comparación para descriptores human-3.3.6/faceres; no obtiene imágenes ni detecta presencia. */
public final class FaceMatcher {
    public static final String MODEL = "human-3.3.6/faceres";
    private static final int DIMENSIONS = 1024;
    private static final double MATCH_MIN = 0.55;
    private FaceMatcher() {}
    public static final class Candidate {
        public final String employeeId;
        public final List<double[]> templates;
        public Candidate(String employeeId, List<double[]> templates) {
            this.employeeId = employeeId;
            this.templates = templates;
        }
    }
    public enum Failure { NONE, INVALID_SAMPLE, PRESENCE_FAILED, NO_MATCH }
    public static final class Result {
        public final Failure failure;
        public final String employeeId;
        public final double score;
        private Result(Failure failure, String employeeId, double score) {
            this.failure = failure; this.employeeId = employeeId; this.score = score;
        }
    }
    private static double[] normalize(double[] vector) {
        if (vector == null || vector.length != DIMENSIONS) return null;
        double norm = 0;
        for (double value : vector) {
            if (!Double.isFinite(value)) return null;
            norm += value * value;
        }
        if (!Double.isFinite(norm) || norm <= 0) return null;
        norm = Math.sqrt(norm);
        double[] result = new double[DIMENSIONS];
        for (int i = 0; i < DIMENSIONS; i++) result[i] = vector[i] / norm;
        return result;
    }
    /** El llamador debe proporcionar una lectura del modelo compatible y sus valores de presencia. */
    public static Result match(double[] embedding, double live, double real, String model, List<Candidate> candidates) {
        if (!MODEL.equals(model) || candidates == null) return new Result(Failure.INVALID_SAMPLE, null, -1);
        double[] sample = normalize(embedding);
        if (sample == null) return new Result(Failure.INVALID_SAMPLE, null, -1);
        if (!Double.isFinite(live) || !Double.isFinite(real) || live < .2 || real < .25 || live > 1 || real > 1)
            return new Result(Failure.PRESENCE_FAILED, null, -1);
        String best = null;
        double bestScore = -1;
        for (Candidate candidate : candidates) {
            if (candidate == null || candidate.employeeId == null || candidate.templates == null) continue;
            for (double[] raw : candidate.templates) {
                double[] template = normalize(raw);
                if (template == null) continue;
                double score = 0;
                for (int i = 0; i < DIMENSIONS; i++) score += sample[i] * template[i];
                if (score > bestScore) { bestScore = score; best = candidate.employeeId; }
            }
        }
        if (best == null || bestScore < MATCH_MIN) return new Result(Failure.NO_MATCH, null, bestScore);
        return new Result(Failure.NONE, best, bestScore);
    }
}
