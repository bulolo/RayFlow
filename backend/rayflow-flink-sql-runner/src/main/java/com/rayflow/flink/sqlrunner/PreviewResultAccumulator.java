package com.rayflow.flink.sqlrunner;

import org.apache.flink.api.common.accumulators.Accumulator;

final class PreviewResultAccumulator implements Accumulator<String, String> {

    static final String NAME = "rayflow.preview.result";

    private String payload = "";

    @Override
    public void add(String value) {
        payload = value == null ? "" : value;
    }

    @Override
    public String getLocalValue() {
        return payload;
    }

    @Override
    public void resetLocal() {
        payload = "";
    }

    @Override
    public void merge(Accumulator<String, String> other) {
        String otherPayload = other == null ? null : other.getLocalValue();
        if (otherPayload != null && !otherPayload.isBlank()) {
            payload = otherPayload;
        }
    }

    @Override
    public Accumulator<String, String> clone() {
        PreviewResultAccumulator copy = new PreviewResultAccumulator();
        copy.payload = payload;
        return copy;
    }
}
