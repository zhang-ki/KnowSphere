package com.knowsphere.shared;

import java.util.List;
import org.springframework.data.domain.Page;

public record PageResponse<T>(
        List<T> items,
        int page,
        int pageSize,
        long total
) {
    public static <T> PageResponse<T> from(Page<T> springPage, int page, int pageSize) {
        return new PageResponse<>(
                springPage.getContent(),
                page,
                pageSize,
                springPage.getTotalElements()
        );
    }
}
