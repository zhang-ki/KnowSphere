package com.knowsphere.resource;

import jakarta.validation.constraints.Size;
import java.util.UUID;

public record WebPageImportRequest(
        @Size(max = 2048) String url,
        @Size(max = 200) String displayName,
        UUID resourceId
) {
}
