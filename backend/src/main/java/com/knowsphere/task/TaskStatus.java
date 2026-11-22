package com.knowsphere.task;

public enum TaskStatus {
    QUEUED(1, false),
    DISPATCHED(2, false),
    RUNNING(3, false),
    SUCCEEDED(4, true),
    FAILED(4, true);

    private final int stageRank;
    private final boolean terminal;

    TaskStatus(int stageRank, boolean terminal) {
        this.stageRank = stageRank;
        this.terminal = terminal;
    }

    public int stageRank() {
        return stageRank;
    }

    public boolean isTerminal() {
        return terminal;
    }

    public boolean canTransitionTo(TaskStatus next) {
        if (this.terminal || next == null) {
            return false;
        }
        return switch (this) {
            case QUEUED -> next == DISPATCHED || next == FAILED;
            case DISPATCHED -> next == RUNNING || next == FAILED;
            case RUNNING -> next == SUCCEEDED || next == FAILED;
            case SUCCEEDED, FAILED -> false;
        };
    }
}
