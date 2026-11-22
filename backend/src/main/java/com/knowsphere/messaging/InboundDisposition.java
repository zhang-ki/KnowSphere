package com.knowsphere.messaging;

/** What the transport should do with the delivery. */
public enum InboundDisposition {
    PROCESSED,
    DUPLICATE_IGNORED,
    REJECTED_STALE_STATE,
    REQUEUED_TRANSIENT,
    DEAD_LETTERED
}