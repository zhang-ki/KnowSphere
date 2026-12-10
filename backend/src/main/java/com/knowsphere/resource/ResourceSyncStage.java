package com.knowsphere.resource;

/**
 * Finer-grained processing stage while {@link AgentSyncStatus#SYNC_PENDING} is active:
 * <ul>
 *   <li>{@link #QUEUED}: waiting in KnowSphere/RabbitMQ or KnowledgeWeaver's mutation queue behind earlier work.</li>
 *   <li>{@link #INDEXING}: actively executing ingestion/indexing in KnowledgeWeaver.</li>
 * </ul>
 */
public enum ResourceSyncStage {
    QUEUED,
    INDEXING
}
