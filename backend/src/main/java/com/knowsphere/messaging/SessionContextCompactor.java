package com.knowsphere.messaging;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * Rolling conversation-context window and deterministic fallback compactor.
 * Keeps the most recent turns verbatim while compacting older turns into a bounded rolling summary
 * so long multi-turn sessions never overflow model context budgets.
 */
public final class SessionContextCompactor {

    public static final int RECENT_WINDOW_TURNS = 4;
    public static final int MAX_TURN_CHARS = 500;
    public static final int MAX_SUMMARY_CHARS = 1800;
    private static final int MAX_BULLET_Q_CHARS = 80;
    private static final int MAX_BULLET_A_CHARS = 180;

    private SessionContextCompactor() {
    }

    public record PriorTurn(
            Instant createdAt,
            String question,
            String answer
    ) {
    }

    public record ContextWindow(
            String persistedSummary,
            String effectiveSummary,
            List<Map<String, String>> recentMessages,
            List<Map<String, String>> turnsToCompress,
            Instant newlyCoveredUntil,
            int totalCoveredTurns
    ) {
    }

    public static ContextWindow buildWindow(
            List<PriorTurn> chronologicalTurns,
            String existingSummary,
            Instant existingCoveredUntil,
            int existingCoveredTurns
    ) {
        if (chronologicalTurns == null || chronologicalTurns.isEmpty()) {
            String cleanSummary = normalizeSummary(existingSummary);
            return new ContextWindow(
                    cleanSummary,
                    cleanSummary,
                    List.of(),
                    List.of(),
                    existingCoveredUntil,
                    existingCoveredTurns
            );
        }

        int total = chronologicalTurns.size();
        int recentStart = Math.max(0, total - RECENT_WINDOW_TURNS);
        List<PriorTurn> olderTurns = chronologicalTurns.subList(0, recentStart);
        List<PriorTurn> recentTurns = chronologicalTurns.subList(recentStart, total);

        List<Map<String, String>> recentMessages = toMessages(recentTurns);

        List<PriorTurn> newlyEvicted = new ArrayList<>();
        for (PriorTurn turn : olderTurns) {
            if (existingCoveredUntil == null
                    || (turn.createdAt() != null && turn.createdAt().isAfter(existingCoveredUntil))) {
                newlyEvicted.add(turn);
            }
        }

        String cleanExisting = normalizeSummary(existingSummary);
        if (newlyEvicted.isEmpty()) {
            return new ContextWindow(
                    cleanExisting,
                    cleanExisting,
                    recentMessages,
                    List.of(),
                    existingCoveredUntil,
                    existingCoveredTurns
            );
        }

        String compacted = compactDeterministic(cleanExisting, newlyEvicted);
        Instant newCoveredUntil = existingCoveredUntil;
        for (PriorTurn turn : newlyEvicted) {
            if (turn.createdAt() != null && (newCoveredUntil == null || turn.createdAt().isAfter(newCoveredUntil))) {
                newCoveredUntil = turn.createdAt();
            }
        }
        int newCoveredCount = Math.max(existingCoveredTurns + newlyEvicted.size(), olderTurns.size());
        return new ContextWindow(
                cleanExisting,
                compacted,
                recentMessages,
                toMessages(newlyEvicted),
                newCoveredUntil,
                newCoveredCount
        );
    }

    public static String compactDeterministic(String existingSummary, List<PriorTurn> newlyEvicted) {
        List<String> lines = new ArrayList<>();
        if (existingSummary != null && !existingSummary.isBlank()) {
            for (String rawLine : existingSummary.split("\\R")) {
                String line = rawLine.trim();
                if (!line.isEmpty()) {
                    lines.add(line);
                }
            }
        }
        for (PriorTurn turn : newlyEvicted) {
            String q = singleLineTruncate(turn.question(), MAX_BULLET_Q_CHARS);
            String a = singleLineTruncate(turn.answer(), MAX_BULLET_A_CHARS);
            if (q.isEmpty() && a.isEmpty()) {
                continue;
            }
            String bullet = a.isEmpty()
                    ? "- 问: " + q
                    : "- 问: " + q + " | 答: " + a;
            lines.add(bullet);
        }
        // Drop oldest lines first whenever the rolling summary exceeds MAX_SUMMARY_CHARS.
        String joined = String.join("\n", lines);
        while (joined.length() > MAX_SUMMARY_CHARS && lines.size() > 1) {
            lines.remove(0);
            joined = String.join("\n", lines);
        }
        if (joined.length() > MAX_SUMMARY_CHARS) {
            joined = joined.substring(0, MAX_SUMMARY_CHARS - 3) + "...";
        }
        return joined;
    }

    public static String normalizeSummary(String text) {
        if (text == null) {
            return "";
        }
        String trimmed = text.trim();
        if (trimmed.length() <= MAX_SUMMARY_CHARS) {
            return trimmed;
        }
        return trimmed.substring(0, MAX_SUMMARY_CHARS - 3) + "...";
    }

    public static String truncateTurnText(String text) {
        if (text == null) {
            return "";
        }
        String trimmed = text.trim();
        if (trimmed.length() <= MAX_TURN_CHARS) {
            return trimmed;
        }
        return trimmed.substring(0, MAX_TURN_CHARS) + "...";
    }

    private static List<Map<String, String>> toMessages(List<PriorTurn> turns) {
        List<Map<String, String>> out = new ArrayList<>();
        for (PriorTurn turn : turns) {
            String q = truncateTurnText(turn.question());
            String a = truncateTurnText(turn.answer());
            if (!q.isEmpty()) {
                out.add(Map.of("role", "user", "content", q));
            }
            if (!a.isEmpty()) {
                out.add(Map.of("role", "assistant", "content", a));
            }
        }
        return out;
    }

    private static String singleLineTruncate(String text, int maxChars) {
        if (text == null) {
            return "";
        }
        String compact = text.replaceAll("\\s+", " ").trim();
        if (compact.length() <= maxChars) {
            return compact;
        }
        return compact.substring(0, Math.max(1, maxChars - 3)) + "...";
    }
}
