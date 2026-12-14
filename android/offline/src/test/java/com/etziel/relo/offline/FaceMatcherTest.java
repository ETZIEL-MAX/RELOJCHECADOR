package com.etziel.relo.offline;

import static org.junit.Assert.*;
import java.util.Arrays;
import java.util.Collections;
import org.junit.Test;

public class FaceMatcherTest {
    private double[] vector(int pos) { double[] v = new double[1024]; v[pos] = 1; return v; }
    private FaceMatcher.Candidate candidate(String id, int pos) {
        return new FaceMatcher.Candidate(id, Collections.singletonList(vector(pos)));
    }
    @Test public void choosesClosestRegisteredIdentity() {
        FaceMatcher.Result result = FaceMatcher.match(vector(1), .9, .8, FaceMatcher.MODEL,
                Arrays.asList(candidate("otro", 0), candidate("empleado", 1)));
        assertEquals(FaceMatcher.Failure.NONE, result.failure);
        assertEquals("empleado", result.employeeId);
    }
    @Test public void refusesFailedPresenceUnknownModelAndNonMatch() {
        assertEquals(FaceMatcher.Failure.PRESENCE_FAILED, FaceMatcher.match(vector(1), .1, .8, FaceMatcher.MODEL,
                Collections.singletonList(candidate("empleado", 1))).failure);
        assertEquals(FaceMatcher.Failure.INVALID_SAMPLE, FaceMatcher.match(vector(1), .9, .8, "otro-modelo",
                Collections.singletonList(candidate("empleado", 1))).failure);
        assertEquals(FaceMatcher.Failure.NO_MATCH, FaceMatcher.match(vector(1), .9, .8, FaceMatcher.MODEL,
                Collections.singletonList(candidate("empleado", 0))).failure);
        assertEquals(FaceMatcher.Failure.INVALID_SAMPLE, FaceMatcher.match(new double[1024], .9, .8, FaceMatcher.MODEL,
                Collections.singletonList(candidate("empleado", 1))).failure);
    }
}
