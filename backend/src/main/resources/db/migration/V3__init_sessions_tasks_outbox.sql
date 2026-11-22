CREATE TABLE sessions (
    id UUID NOT NULL PRIMARY KEY,
    space_id UUID NOT NULL,
    owner_user_id UUID NOT NULL,
    title VARCHAR(200) NOT NULL,
    status VARCHAR(32) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL,
    CONSTRAINT fk_sessions_space FOREIGN KEY (space_id) REFERENCES spaces (id),
    CONSTRAINT fk_sessions_owner FOREIGN KEY (owner_user_id) REFERENCES users (id),
    CONSTRAINT chk_sessions_status CHECK (status IN ('ACTIVE', 'ARCHIVED'))
);

CREATE TABLE tasks (
    id UUID NOT NULL PRIMARY KEY,
    space_id UUID NOT NULL,
    session_id UUID,
    submitted_by UUID NOT NULL,
    operation VARCHAR(32) NOT NULL,
    knowledge_base_ids_json VARCHAR(2048) NOT NULL,
    input_question VARCHAR(4000) NOT NULL,
    input_focus_hints_json VARCHAR(4096) NOT NULL,
    status VARCHAR(32) NOT NULL,
    execution_mode VARCHAR(32) NOT NULL,
    correlation_id UUID NOT NULL,
    cancel_requested BOOLEAN NOT NULL DEFAULT FALSE,
    cancel_requested_at TIMESTAMP WITH TIME ZONE,
    error_code VARCHAR(64),
    error_message VARCHAR(2000),
    error_retryable BOOLEAN,
    error_occurred_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL,
    finished_at TIMESTAMP WITH TIME ZONE,
    CONSTRAINT fk_tasks_space FOREIGN KEY (space_id) REFERENCES spaces (id),
    CONSTRAINT fk_tasks_session FOREIGN KEY (session_id) REFERENCES sessions (id),
    CONSTRAINT fk_tasks_submitted_by FOREIGN KEY (submitted_by) REFERENCES users (id),
    CONSTRAINT chk_tasks_operation CHECK (operation IN ('QNA', 'INVESTIGATION')),
    CONSTRAINT chk_tasks_status CHECK (status IN ('QUEUED', 'DISPATCHED', 'RUNNING', 'SUCCEEDED', 'FAILED')),
    CONSTRAINT chk_tasks_execution_mode CHECK (execution_mode IN ('FAKE_AGENT_MOCK', 'UNBOUND', 'KNOWLEDGEWEAVER')),
    CONSTRAINT chk_tasks_terminal_state CHECK (
        (status IN ('QUEUED', 'DISPATCHED', 'RUNNING') AND finished_at IS NULL AND error_code IS NULL)
        OR
        (status = 'SUCCEEDED' AND finished_at IS NOT NULL AND error_code IS NULL)
        OR
        (status = 'FAILED' AND finished_at IS NOT NULL AND error_code IS NOT NULL AND error_message IS NOT NULL AND error_retryable IS NOT NULL AND error_occurred_at IS NOT NULL)
    )
);

CREATE TABLE task_knowledge_bases (
    id UUID NOT NULL PRIMARY KEY,
    task_id UUID NOT NULL,
    knowledge_base_id UUID NOT NULL,
    space_id UUID NOT NULL,
    ordinal INTEGER NOT NULL,
    CONSTRAINT uq_task_kbs_task_kb UNIQUE (task_id, knowledge_base_id),
    CONSTRAINT uq_task_kbs_task_ordinal UNIQUE (task_id, ordinal),
    CONSTRAINT fk_task_kbs_task FOREIGN KEY (task_id) REFERENCES tasks (id),
    CONSTRAINT fk_task_kbs_kb FOREIGN KEY (knowledge_base_id) REFERENCES knowledge_bases (id),
    CONSTRAINT fk_task_kbs_space FOREIGN KEY (space_id) REFERENCES spaces (id),
    CONSTRAINT chk_task_kbs_ordinal CHECK (ordinal >= 0)
);

CREATE TABLE task_events (
    id UUID NOT NULL PRIMARY KEY,
    task_id UUID NOT NULL,
    event_seq BIGINT NOT NULL,
    event_id VARCHAR(64) NOT NULL,
    sse_event_type VARCHAR(32) NOT NULL,
    domain_event_type VARCHAR(64) NOT NULL,
    status VARCHAR(32),
    previous_status VARCHAR(32),
    progress_stage VARCHAR(120),
    progress_percent INTEGER,
    progress_message VARCHAR(1000),
    payload_json VARCHAR(32768) NOT NULL,
    source VARCHAR(64) NOT NULL,
    dedupe_key VARCHAR(128) NOT NULL,
    occurred_at TIMESTAMP WITH TIME ZONE NOT NULL,
    CONSTRAINT uq_task_events_task_seq UNIQUE (task_id, event_seq),
    CONSTRAINT uq_task_events_task_event_id UNIQUE (task_id, event_id),
    CONSTRAINT uq_task_events_dedupe_key UNIQUE (dedupe_key),
    CONSTRAINT fk_task_events_task FOREIGN KEY (task_id) REFERENCES tasks (id),
    CONSTRAINT chk_task_events_seq CHECK (event_seq >= 1),
    CONSTRAINT chk_task_events_sse_type CHECK (sse_event_type IN ('task.snapshot', 'task.status', 'task.progress', 'task.completed', 'task.failed')),
    CONSTRAINT chk_task_events_status CHECK (status IS NULL OR status IN ('QUEUED', 'DISPATCHED', 'RUNNING', 'SUCCEEDED', 'FAILED')),
    CONSTRAINT chk_task_events_prev_status CHECK (previous_status IS NULL OR previous_status IN ('QUEUED', 'DISPATCHED', 'RUNNING', 'SUCCEEDED', 'FAILED')),
    CONSTRAINT chk_task_events_percent CHECK (progress_percent IS NULL OR (progress_percent >= 0 AND progress_percent <= 100))
);

CREATE TABLE task_results (
    id UUID NOT NULL PRIMARY KEY,
    task_id UUID NOT NULL,
    space_id UUID NOT NULL,
    result_type VARCHAR(32) NOT NULL,
    title VARCHAR(255),
    summary VARCHAR(8192) NOT NULL,
    status_detail VARCHAR(32) NOT NULL,
    unanswered_items_json VARCHAR(4096) NOT NULL,
    storage_ref VARCHAR(255),
    execution_mode VARCHAR(32) NOT NULL,
    is_mock_result BOOLEAN NOT NULL,
    agent_contract_version VARCHAR(64) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    CONSTRAINT uq_task_results_task UNIQUE (task_id),
    CONSTRAINT fk_task_results_task FOREIGN KEY (task_id) REFERENCES tasks (id),
    CONSTRAINT fk_task_results_space FOREIGN KEY (space_id) REFERENCES spaces (id),
    CONSTRAINT chk_task_results_type CHECK (result_type IN ('ANSWER_SUMMARY', 'INVESTIGATION_REPORT', 'MOCK_PLACEHOLDER')),
    CONSTRAINT chk_task_results_status_detail CHECK (status_detail IN ('ANSWERED', 'INSUFFICIENT', 'CONFLICTED', 'MOCK_RESULT')),
    CONSTRAINT chk_task_results_execution_mode CHECK (execution_mode IN ('FAKE_AGENT_MOCK', 'UNBOUND', 'KNOWLEDGEWEAVER'))
);

CREATE TABLE result_references (
    id UUID NOT NULL PRIMARY KEY,
    task_result_id UUID NOT NULL,
    task_id UUID NOT NULL,
    space_id UUID NOT NULL,
    ordinal INTEGER NOT NULL,
    reference_type VARCHAR(32) NOT NULL,
    knowledge_base_id UUID,
    resource_id UUID,
    resource_version_id UUID,
    display_label VARCHAR(255) NOT NULL,
    excerpt_summary VARCHAR(2000),
    locator_hint VARCHAR(255),
    opaque_ref VARCHAR(255),
    authorization_required BOOLEAN NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    CONSTRAINT uq_result_refs_result_ordinal UNIQUE (task_result_id, ordinal),
    CONSTRAINT fk_result_refs_task_result FOREIGN KEY (task_result_id) REFERENCES task_results (id),
    CONSTRAINT fk_result_refs_task FOREIGN KEY (task_id) REFERENCES tasks (id),
    CONSTRAINT fk_result_refs_space FOREIGN KEY (space_id) REFERENCES spaces (id),
    CONSTRAINT fk_result_refs_kb FOREIGN KEY (knowledge_base_id) REFERENCES knowledge_bases (id),
    CONSTRAINT fk_result_refs_resource FOREIGN KEY (resource_id) REFERENCES resources (id),
    CONSTRAINT fk_result_refs_version FOREIGN KEY (resource_version_id) REFERENCES resource_versions (id),
    CONSTRAINT chk_result_refs_ordinal CHECK (ordinal >= 0),
    CONSTRAINT chk_result_refs_type CHECK (reference_type IN ('EVIDENCE_SUMMARY', 'RESOURCE_LINK', 'OPAQUE_EXTERNAL_REF'))
);

CREATE TABLE outbox_messages (
    id UUID NOT NULL PRIMARY KEY,
    aggregate_type VARCHAR(64) NOT NULL,
    aggregate_id UUID NOT NULL,
    space_id UUID NOT NULL,
    logical_type VARCHAR(64) NOT NULL,
    correlation_id UUID NOT NULL,
    trace_id VARCHAR(64) NOT NULL,
    payload_ref VARCHAR(255),
    opaque_payload_json VARCHAR(16384) NOT NULL,
    status VARCHAR(32) NOT NULL,
    attempt_count INTEGER NOT NULL,
    max_attempts INTEGER NOT NULL,
    next_attempt_at TIMESTAMP WITH TIME ZONE NOT NULL,
    last_error VARCHAR(1000),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL,
    published_at TIMESTAMP WITH TIME ZONE,
    CONSTRAINT fk_outbox_space FOREIGN KEY (space_id) REFERENCES spaces (id),
    CONSTRAINT chk_outbox_status CHECK (status IN ('PENDING', 'PUBLISHED', 'FAILED', 'DEAD_LETTERED')),
    CONSTRAINT chk_outbox_attempts CHECK (attempt_count >= 0 AND max_attempts >= 1)
);

CREATE TABLE inbox_receipts (
    id UUID NOT NULL PRIMARY KEY,
    consumer_name VARCHAR(64) NOT NULL,
    message_id VARCHAR(128) NOT NULL,
    dedupe_key VARCHAR(128) NOT NULL,
    task_id UUID,
    event_type VARCHAR(64) NOT NULL,
    outcome VARCHAR(32) NOT NULL,
    detail_message VARCHAR(500),
    received_at TIMESTAMP WITH TIME ZONE NOT NULL,
    processed_at TIMESTAMP WITH TIME ZONE NOT NULL,
    CONSTRAINT uq_inbox_consumer_message UNIQUE (consumer_name, message_id),
    CONSTRAINT uq_inbox_dedupe_key UNIQUE (dedupe_key),
    CONSTRAINT fk_inbox_task FOREIGN KEY (task_id) REFERENCES tasks (id),
    CONSTRAINT chk_inbox_outcome CHECK (outcome IN ('PROCESSED', 'DUPLICATE_IGNORED', 'REJECTED_STALE_STATE', 'REJECTED_INVALID'))
);

CREATE INDEX idx_sessions_space_status_created ON sessions (space_id, status, created_at DESC);
CREATE INDEX idx_sessions_owner_created ON sessions (owner_user_id, created_at DESC);
CREATE INDEX idx_tasks_space_status_created ON tasks (space_id, status, created_at DESC);
CREATE INDEX idx_tasks_session_created ON tasks (session_id, created_at DESC);
CREATE INDEX idx_task_kbs_kb_id ON task_knowledge_bases (knowledge_base_id);
CREATE INDEX idx_task_events_task_seq ON task_events (task_id, event_seq ASC);
CREATE INDEX idx_result_refs_task_id ON result_references (task_id, ordinal ASC);
CREATE INDEX idx_outbox_status_next_attempt ON outbox_messages (status, next_attempt_at ASC, created_at ASC);
CREATE INDEX idx_outbox_aggregate ON outbox_messages (aggregate_type, aggregate_id);
CREATE INDEX idx_inbox_task_received ON inbox_receipts (task_id, received_at DESC);
