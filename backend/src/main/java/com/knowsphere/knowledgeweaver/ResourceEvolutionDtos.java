package com.knowsphere.knowledgeweaver;

import com.knowsphere.resource.AgentSyncStatus;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

public final class ResourceEvolutionDtos {

    private ResourceEvolutionDtos() {
    }

    public record RefreshResourceRequest(
            @Size(max = 32)
            String refKind,
            @Size(max = 256)
            String refName,
            Boolean strict,
            Boolean retryFailed
    ) {
    }

    public record ResourceRefreshResponse(
            UUID resourceId,
            String kwSourceId,
            AgentSyncStatus syncStatus,
            boolean changed,
            String previousCommitSha,
            String commitSha,
            String treeSha,
            String branch,
            String tag,
            String jobId,
            String jobState,
            Instant syncedAt
    ) {
    }

    public record SourceRevisionItem(
            String revisionId,
            String sourceId,
            String sourceVersionId,
            String originType,
            String commitSha,
            String treeSha,
            String branch,
            String tag,
            String parentCommit,
            String parentRevisionId,
            String manifestHash,
            Instant importedAt,
            String revisionStatus,
            int fileCount,
            boolean isCurrent,
            List<String> generationIds,
            Map<String, Object> metadata
    ) {
    }

    public record SourceRevisionListResponse(
            UUID resourceId,
            String kwSourceId,
            String sourceName,
            int totalRevisions,
            int offset,
            int limit,
            boolean hasMore,
            Integer nextOffset,
            String currentRevisionId,
            List<SourceRevisionItem> revisions
    ) {
    }

    public record ResourceVersionDiffRequest(
            String fromRevisionId,
            String toRevisionId,
            String detailLevel,
            String path,
            Boolean includeImpact,
            Boolean useLlmSummary
    ) {
    }

    public record FileDiffItem(
            String path,
            String previousPath,
            String changeType,
            int linesAdded,
            int linesRemoved,
            String fromDocumentId,
            String toDocumentId,
            List<String> fromEvidenceIds,
            List<String> toEvidenceIds
    ) {
    }

    public record TextDiffHunkItem(
            String path,
            String previousPath,
            int oldStart,
            int oldCount,
            int newStart,
            int newCount,
            List<String> lines,
            String fromEvidenceId,
            String toEvidenceId
    ) {
    }

    public record CodeStructureChangeItem(
            String path,
            String symbolKind,
            String symbolName,
            String changeType,
            String detail,
            String oldSignature,
            String newSignature,
            Integer oldLineStart,
            Integer oldLineEnd,
            Integer newLineStart,
            Integer newLineEnd,
            String fromEvidenceId,
            String toEvidenceId
    ) {
    }

    public record CallRelationChangeItem(
            String path,
            String caller,
            String callee,
            String changeType,
            String previousCallee,
            String fromEvidenceId,
            String toEvidenceId
    ) {
    }

    public record SemanticChangeSummaryItem(
            List<String> functionalChanges,
            List<String> structuralChanges,
            List<String> dependencyChanges,
            List<String> compatibilityRisks,
            String narrative,
            boolean llmGenerated
    ) {
    }

    public record CallGraphEdgeItem(
            String caller,
            String callee,
            String direction,
            int depth,
            String path,
            Integer lineStart,
            Integer lineEnd,
            String evidenceId
    ) {
    }

    public record ImpactAnalysisItem(
            String sourceId,
            String fromRevisionId,
            String toRevisionId,
            List<String> changedSymbols,
            List<CallGraphEdgeItem> directCallers,
            List<String> affectedModules,
            List<String> addedDependencies,
            List<String> removedDependencies,
            String summary,
            List<String> evidenceIds
    ) {
    }

    public record ResourceVersionDiffResponse(
            UUID resourceId,
            String kwSourceId,
            String sourceName,
            String fromRevisionId,
            String toRevisionId,
            String fromCommitSha,
            String toCommitSha,
            String detailLevel,
            int fileCountBefore,
            int fileCountAfter,
            int filesAdded,
            int filesDeleted,
            int filesModified,
            int filesRenamed,
            List<FileDiffItem> fileDiffs,
            List<TextDiffHunkItem> textHunks,
            List<CodeStructureChangeItem> codeChanges,
            List<CallRelationChangeItem> callChanges,
            SemanticChangeSummaryItem semanticSummary,
            ImpactAnalysisItem impactAnalysis,
            List<String> evidenceIds
    ) {
    }

    public record OutlineEntryItem(
            String structureId,
            String kind,
            String title,
            int level,
            String qualname,
            Integer page,
            Integer lineStart,
            Integer lineEnd,
            String evidenceId
    ) {
    }

    public record DocumentOutlineItem(
            String sourceId,
            String sourceName,
            String sourceKind,
            String documentId,
            String relativePath,
            Integer pageCount,
            Integer lineCount,
            List<OutlineEntryItem> entries
    ) {
    }

    public record ResourceOutlineResponse(
            UUID resourceId,
            String kwSourceId,
            int totalDocuments,
            List<DocumentOutlineItem> documents
    ) {
    }

    public record ResourceContextReadRequest(
            @NotBlank(message = "mode 不能为空")
            String mode,
            String evidenceId,
            String path,
            String revisionId,
            @Min(1)
            Integer lineStart,
            @Min(1)
            Integer lineEnd,
            @Min(1)
            Integer pageStart,
            @Min(1)
            Integer pageEnd,
            @Min(1) @Max(5)
            Integer window,
            @Min(200) @Max(16000)
            Integer maxChars
    ) {
    }

    public record ContextPassageItem(
            String chunkId,
            String evidenceId,
            String sourceId,
            String sourceName,
            String relativePath,
            boolean isParent,
            Map<String, Object> locator,
            String text
    ) {
    }

    public record ResourceContextReadResponse(
            UUID resourceId,
            String kwSourceId,
            String mode,
            String sourceId,
            String sourceName,
            String relativePath,
            String anchorEvidenceId,
            boolean truncated,
            List<ContextPassageItem> passages
    ) {
    }

    public record ResourceGrepRequest(
            @NotBlank(message = "pattern 不能为空")
            @Size(min = 1, max = 2000, message = "pattern 长度必须在 1 到 2000 个字符之间")
            String pattern,
            Boolean regex,
            Boolean caseSensitive,
            String pathGlob,
            String revisionId,
            @Min(0) @Max(5)
            Integer contextLines,
            @Min(1) @Max(50)
            Integer maxMatches
    ) {
    }

    public record GrepMatchItem(
            String sourceId,
            String sourceName,
            String documentId,
            String relativePath,
            String revisionId,
            int lineNumber,
            int columnStart,
            int columnEnd,
            String lineText,
            List<String> contextBefore,
            List<String> contextAfter,
            String evidenceId,
            Map<String, Object> locator
    ) {
    }

    public record ResourceGrepResponse(
            UUID resourceId,
            String kwSourceId,
            String pattern,
            boolean regex,
            boolean caseSensitive,
            int totalMatches,
            boolean truncated,
            List<GrepMatchItem> matches
    ) {
    }

    public record ResourceCallGraphResponse(
            UUID resourceId,
            String kwSourceId,
            String symbol,
            List<String> resolvedSymbols,
            String sourceId,
            String revisionId,
            String direction,
            int maxDepth,
            List<CallGraphEdgeItem> callers,
            List<CallGraphEdgeItem> callees,
            List<String> affectedModules,
            List<String> evidenceIds
    ) {
    }
}
