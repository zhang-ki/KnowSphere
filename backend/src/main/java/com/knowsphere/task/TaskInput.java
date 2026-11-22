package com.knowsphere.task;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.List;

@JsonInclude(JsonInclude.Include.NON_NULL)
public record TaskInput(
        String question,
        List<String> focusHints
) {
}
