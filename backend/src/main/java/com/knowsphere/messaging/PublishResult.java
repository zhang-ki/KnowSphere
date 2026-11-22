package com.knowsphere.messaging;

public record PublishResult(Outcome outcome, String detail) {
    public enum Outcome { ACK, NACK, TIMEOUT, UNROUTABLE }

    public static PublishResult ack() { return new PublishResult(Outcome.ACK, null); }
    public static PublishResult of(Outcome o, String detail) { return new PublishResult(o, detail); }
}