package com.knowsphere.knowledgeweaver;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.knowsphere.knowledgeweaver.ResourceEvolutionDtos.CallGraphEdgeItem;
import com.knowsphere.knowledgeweaver.ResourceEvolutionDtos.CallRelationChangeItem;
import com.knowsphere.knowledgeweaver.ResourceEvolutionDtos.CodeStructureChangeItem;
import com.knowsphere.knowledgeweaver.ResourceEvolutionDtos.ContextPassageItem;
import com.knowsphere.knowledgeweaver.ResourceEvolutionDtos.DocumentOutlineItem;
import com.knowsphere.knowledgeweaver.ResourceEvolutionDtos.FileDiffItem;
import com.knowsphere.knowledgeweaver.ResourceEvolutionDtos.GrepMatchItem;
import com.knowsphere.knowledgeweaver.ResourceEvolutionDtos.ImpactAnalysisItem;
import com.knowsphere.knowledgeweaver.ResourceEvolutionDtos.OutlineEntryItem;
import com.knowsphere.knowledgeweaver.ResourceEvolutionDtos.ResourceCallGraphResponse;
import com.knowsphere.knowledgeweaver.ResourceEvolutionDtos.ResourceContextReadResponse;
import com.knowsphere.knowledgeweaver.ResourceEvolutionDtos.ResourceGrepRequest;
import com.knowsphere.knowledgeweaver.ResourceEvolutionDtos.ResourceGrepResponse;
import com.knowsphere.knowledgeweaver.ResourceEvolutionDtos.ResourceOutlineResponse;
import com.knowsphere.knowledgeweaver.ResourceEvolutionDtos.ResourceVersionDiffResponse;
import com.knowsphere.knowledgeweaver.ResourceEvolutionDtos.SemanticChangeSummaryItem;
import com.knowsphere.knowledgeweaver.ResourceEvolutionDtos.SourceRevisionItem;
import com.knowsphere.knowledgeweaver.ResourceEvolutionDtos.SourceRevisionListResponse;
import com.knowsphere.knowledgeweaver.ResourceEvolutionDtos.TextDiffHunkItem;
import com.knowsphere.resource.ResourceEntity;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;

@Service
class ResourceResponseMapper {
    private static final TypeReference<Map<String, Object>> MAP_TYPE = new TypeReference<>() {};

    private final ObjectMapper objectMapper;

    ResourceResponseMapper(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
    }

    SourceRevisionListResponse revisions(
            ResourceEntity resource, String kwSourceId, JsonNode root, int offset, int limit
    ) {
        List<SourceRevisionItem> revisions = new ArrayList<>();
        for (JsonNode item : arrayNode(root.path("revisions"))) {
            revisions.add(new SourceRevisionItem(
                    item.path("revision_id").asText(""),
                    item.path("source_id").asText(kwSourceId),
                    textOrNull(item, "source_version_id"),
                    item.path("origin_type").asText("local"),
                    textOrNull(item, "commit_sha"),
                    textOrNull(item, "tree_sha"),
                    textOrNull(item, "branch"),
                    textOrNull(item, "tag"),
                    textOrNull(item, "parent_commit"),
                    textOrNull(item, "parent_revision_id"),
                    item.path("manifest_hash").asText(""),
                    parseInstant(item.path("imported_at")),
                    item.path("revision_status").asText("ready"),
                    item.path("file_count").asInt(0),
                    item.path("is_current").asBoolean(false),
                    stringList(item.path("generation_ids")),
                    mapValue(item.path("metadata"))
            ));
        }

        int totalRevisions = root.path("total_revisions").asInt(revisions.size());
        int resolvedOffset = root.path("offset").asInt(offset);
        int resolvedLimit = root.path("limit").asInt(limit);
        boolean hasMore = root.has("has_more")
                ? root.path("has_more").asBoolean(false)
                : (resolvedOffset + revisions.size() < totalRevisions);
        Integer nextOffset = null;
        if (root.has("next_offset") && !root.path("next_offset").isNull()) {
            nextOffset = root.path("next_offset").asInt();
        } else if (hasMore) {
            nextOffset = resolvedOffset + revisions.size();
        }

        return new SourceRevisionListResponse(
                resource.getId(),
                kwSourceId,
                root.path("source_name").asText(resource.getDisplayName()),
                totalRevisions,
                resolvedOffset,
                resolvedLimit,
                hasMore,
                nextOffset,
                textOrNull(root, "current_revision_id"),
                revisions
        );
    }

    ResourceOutlineResponse outline(
            ResourceEntity resource, String kwSourceId, JsonNode root
    ) {
        List<DocumentOutlineItem> docs = new ArrayList<>();
        for (JsonNode doc : arrayNode(root.path("documents"))) {
            List<OutlineEntryItem> entries = new ArrayList<>();
            for (JsonNode entry : arrayNode(doc.path("entries"))) {
                entries.add(new OutlineEntryItem(
                        entry.path("structure_id").asText(""),
                        entry.path("kind").asText(""),
                        entry.path("title").asText(""),
                        entry.path("level").asInt(1),
                        textOrNull(entry, "qualname"),
                        intOrNull(entry, "page"),
                        intOrNull(entry, "line_start"),
                        intOrNull(entry, "line_end"),
                        textOrNull(entry, "evidence_id")
                ));
            }
            docs.add(new DocumentOutlineItem(
                    doc.path("source_id").asText(kwSourceId),
                    doc.path("source_name").asText(resource.getDisplayName()),
                    doc.path("source_kind").asText(""),
                    doc.path("document_id").asText(""),
                    doc.path("relative_path").asText(""),
                    intOrNull(doc, "page_count"),
                    intOrNull(doc, "line_count"),
                    entries
            ));
        }

        return new ResourceOutlineResponse(
                resource.getId(),
                kwSourceId,
                root.path("total_documents").asInt(docs.size()),
                docs
        );
    }

    ResourceContextReadResponse context(
            ResourceEntity resource, String kwSourceId, JsonNode root, String mode
    ) {
        List<ContextPassageItem> passages = new ArrayList<>();
        for (JsonNode p : arrayNode(root.path("passages"))) {
            passages.add(new ContextPassageItem(
                    textOrNull(p, "chunk_id"),
                    textOrNull(p, "evidence_id"),
                    p.path("source_id").asText(kwSourceId),
                    p.path("source_name").asText(resource.getDisplayName()),
                    p.path("relative_path").asText(""),
                    p.path("is_parent").asBoolean(false),
                    mapValue(p.path("locator")),
                    p.path("text").asText("")
            ));
        }

        return new ResourceContextReadResponse(
                resource.getId(),
                kwSourceId,
                root.path("mode").asText(mode),
                root.path("source_id").asText(kwSourceId),
                root.path("source_name").asText(resource.getDisplayName()),
                root.path("relative_path").asText(""),
                textOrNull(root, "anchor_evidence_id"),
                root.path("truncated").asBoolean(false),
                passages
        );
    }

    ResourceGrepResponse grep(
            ResourceEntity resource, String kwSourceId, JsonNode root, ResourceGrepRequest request
    ) {
        List<GrepMatchItem> matches = new ArrayList<>();
        for (JsonNode m : arrayNode(root.path("matches"))) {
            matches.add(new GrepMatchItem(
                    m.path("source_id").asText(kwSourceId),
                    m.path("source_name").asText(resource.getDisplayName()),
                    m.path("document_id").asText(""),
                    m.path("relative_path").asText(""),
                    textOrNull(m, "revision_id"),
                    m.path("line_number").asInt(0),
                    m.path("column_start").asInt(0),
                    m.path("column_end").asInt(0),
                    m.path("line_text").asText(""),
                    stringList(m.path("context_before")),
                    stringList(m.path("context_after")),
                    textOrNull(m, "evidence_id"),
                    mapValue(m.path("locator"))
            ));
        }

        return new ResourceGrepResponse(
                resource.getId(),
                kwSourceId,
                root.path("pattern").asText(request.pattern()),
                root.path("regex").asBoolean(Boolean.TRUE.equals(request.regex())),
                root.path("case_sensitive").asBoolean(request.caseSensitive() == null || request.caseSensitive()),
                root.path("total_matches").asInt(matches.size()),
                root.path("truncated").asBoolean(false),
                matches
        );
    }

    ResourceCallGraphResponse callGraph(
            ResourceEntity resource, String kwSourceId, JsonNode root, String cleanSymbol, String direction, int maxDepth
    ) {
        return new ResourceCallGraphResponse(
                resource.getId(),
                kwSourceId,
                root.path("symbol").asText(cleanSymbol),
                stringList(root.path("resolved_symbols")),
                textOrNull(root, "source_id") != null ? textOrNull(root, "source_id") : kwSourceId,
                textOrNull(root, "revision_id"),
                root.path("direction").asText(direction),
                root.path("max_depth").asInt(maxDepth),
                mapCallGraphEdges(root.path("callers")),
                mapCallGraphEdges(root.path("callees")),
                stringList(root.path("affected_modules")),
                stringList(root.path("evidence_ids"))
        );
    }

    ResourceVersionDiffResponse diff(
            UUID resourceId,
            String kwSourceId,
            String fallbackSourceName,
            JsonNode root
    ) {
        List<FileDiffItem> fileDiffs = new ArrayList<>();
        for (JsonNode f : arrayNode(root.path("file_diffs"))) {
            fileDiffs.add(new FileDiffItem(
                    f.path("path").asText(""),
                    textOrNull(f, "previous_path"),
                    f.path("change_type").asText("modified"),
                    f.path("lines_added").asInt(0),
                    f.path("lines_removed").asInt(0),
                    textOrNull(f, "from_document_id"),
                    textOrNull(f, "to_document_id"),
                    stringList(f.path("from_evidence_ids")),
                    stringList(f.path("to_evidence_ids"))
            ));
        }

        List<TextDiffHunkItem> textHunks = new ArrayList<>();
        for (JsonNode h : arrayNode(root.path("text_hunks"))) {
            textHunks.add(new TextDiffHunkItem(
                    h.path("path").asText(""),
                    textOrNull(h, "previous_path"),
                    h.path("old_start").asInt(0),
                    h.path("old_count").asInt(0),
                    h.path("new_start").asInt(0),
                    h.path("new_count").asInt(0),
                    stringList(h.path("lines")),
                    textOrNull(h, "from_evidence_id"),
                    textOrNull(h, "to_evidence_id")
            ));
        }

        List<CodeStructureChangeItem> codeChanges = new ArrayList<>();
        for (JsonNode c : arrayNode(root.path("code_changes"))) {
            codeChanges.add(new CodeStructureChangeItem(
                    c.path("path").asText(""),
                    c.path("symbol_kind").asText("function"),
                    c.path("symbol_name").asText(""),
                    c.path("change_type").asText("modified"),
                    c.path("detail").asText(""),
                    textOrNull(c, "old_signature"),
                    textOrNull(c, "new_signature"),
                    intOrNull(c, "old_line_start"),
                    intOrNull(c, "old_line_end"),
                    intOrNull(c, "new_line_start"),
                    intOrNull(c, "new_line_end"),
                    textOrNull(c, "from_evidence_id"),
                    textOrNull(c, "to_evidence_id")
            ));
        }

        List<CallRelationChangeItem> callChanges = new ArrayList<>();
        for (JsonNode cc : arrayNode(root.path("call_changes"))) {
            callChanges.add(new CallRelationChangeItem(
                    cc.path("path").asText(""),
                    cc.path("caller").asText(""),
                    cc.path("callee").asText(""),
                    cc.path("change_type").asText("modified"),
                    textOrNull(cc, "previous_callee"),
                    textOrNull(cc, "from_evidence_id"),
                    textOrNull(cc, "to_evidence_id")
            ));
        }

        JsonNode semNode = root.path("semantic_summary");
        SemanticChangeSummaryItem semanticSummary = new SemanticChangeSummaryItem(
                stringList(semNode.path("functional_changes")),
                stringList(semNode.path("structural_changes")),
                stringList(semNode.path("dependency_changes")),
                stringList(semNode.path("compatibility_risks")),
                semNode.path("narrative").asText(""),
                semNode.path("llm_generated").asBoolean(false)
        );

        ImpactAnalysisItem impactAnalysis = null;
        JsonNode impNode = root.path("impact_analysis");
        if (impNode != null && impNode.isObject()) {
            impactAnalysis = new ImpactAnalysisItem(
                    impNode.path("source_id").asText(kwSourceId),
                    impNode.path("from_revision_id").asText(""),
                    impNode.path("to_revision_id").asText(""),
                    stringList(impNode.path("changed_symbols")),
                    mapCallGraphEdges(impNode.path("direct_callers")),
                    stringList(impNode.path("affected_modules")),
                    stringList(impNode.path("added_dependencies")),
                    stringList(impNode.path("removed_dependencies")),
                    impNode.path("summary").asText(""),
                    stringList(impNode.path("evidence_ids"))
            );
        }

        return new ResourceVersionDiffResponse(
                resourceId,
                kwSourceId,
                root.path("source_name").asText(fallbackSourceName),
                root.path("from_revision_id").asText(""),
                root.path("to_revision_id").asText(""),
                textOrNull(root, "from_commit_sha"),
                textOrNull(root, "to_commit_sha"),
                root.path("detail_level").asText("standard"),
                root.path("file_count_before").asInt(0),
                root.path("file_count_after").asInt(0),
                root.path("files_added").asInt(0),
                root.path("files_deleted").asInt(0),
                root.path("files_modified").asInt(0),
                root.path("files_renamed").asInt(0),
                fileDiffs,
                textHunks,
                codeChanges,
                callChanges,
                semanticSummary,
                impactAnalysis,
                stringList(root.path("evidence_ids"))
        );
    }

    private List<CallGraphEdgeItem> mapCallGraphEdges(JsonNode array) {
        List<CallGraphEdgeItem> items = new ArrayList<>();
        for (JsonNode e : arrayNode(array)) {
            items.add(new CallGraphEdgeItem(
                    e.path("caller").asText(""),
                    e.path("callee").asText(""),
                    e.path("direction").asText("caller"),
                    e.path("depth").asInt(1),
                    e.path("path").asText(""),
                    intOrNull(e, "line_start"),
                    intOrNull(e, "line_end"),
                    textOrNull(e, "evidence_id")
            ));
        }
        return items;
    }

    static Iterable<JsonNode> arrayNode(JsonNode node) {
        return node != null && node.isArray() ? node : List.of();
    }

    static String textOrNull(JsonNode node, String field) {
        if (node == null || node.isMissingNode() || node.isNull()) {
            return null;
        }
        JsonNode child = node.path(field);
        if (child.isMissingNode() || child.isNull()) {
            return null;
        }
        String text = child.asText();
        return text == null || text.isBlank() ? null : text;
    }

    private static Integer intOrNull(JsonNode node, String field) {
        if (node == null || node.isMissingNode() || node.isNull()) {
            return null;
        }
        JsonNode child = node.path(field);
        return child.isNumber() ? child.asInt() : null;
    }

    static Instant parseInstant(JsonNode node) {
        if (node == null || node.isMissingNode() || node.isNull()) {
            return Instant.EPOCH;
        }
        String raw = node.asText("");
        if (raw.isBlank()) {
            return Instant.EPOCH;
        }
        try {
            return Instant.parse(raw);
        } catch (Exception ex) {
            return Instant.EPOCH;
        }
    }

    private static List<String> stringList(JsonNode node) {
        List<String> out = new ArrayList<>();
        for (JsonNode child : arrayNode(node)) {
            if (!child.isNull()) {
                out.add(child.asText());
            }
        }
        return out;
    }

    private Map<String, Object> mapValue(JsonNode node) {
        if (node == null || !node.isObject()) {
            return Map.of();
        }
        try {
            return objectMapper.convertValue(node, MAP_TYPE);
        } catch (IllegalArgumentException ex) {
            return Map.of();
        }
    }
}
