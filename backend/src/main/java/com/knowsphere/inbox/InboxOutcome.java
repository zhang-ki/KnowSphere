package com.knowsphere.inbox;

public enum InboxOutcome {
    PROCESSED,
    DUPLICATE_IGNORED,
    REJECTED_STALE_STATE,
    REJECTED_INVALID
}
