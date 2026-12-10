package com.knowsphere.shared;

import java.util.List;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;

public final class PaginationParams {

    public static final int DEFAULT_PAGE = 1;
    public static final int DEFAULT_PAGE_SIZE = 20;
    public static final int MAX_PAGE = 100_000;
    public static final int MAX_PAGE_SIZE = 100;

    private PaginationParams() {
    }

    public static Pageable toPageable(Integer rawPage, Integer rawPageSize, Sort sort) {
        int page = rawPage == null ? DEFAULT_PAGE : rawPage;
        int pageSize = rawPageSize == null ? DEFAULT_PAGE_SIZE : rawPageSize;

        if (page < 1) {
            throw ApiException.invalidArgument(
                    "请求参数不合法：page 必须大于或等于 1",
                    List.of(new ErrorDetail("page", "OUT_OF_RANGE", "MIN_VALUE_VIOLATED", "page 不能小于 1"))
            );
        }
        if (page > MAX_PAGE) {
            throw ApiException.invalidArgument(
                    "请求参数不合法：page 超出最大分页范围",
                    List.of(new ErrorDetail("page", "OUT_OF_RANGE", "MAX_VALUE_EXCEEDED", "page 不能超过 " + MAX_PAGE))
            );
        }
        if (pageSize < 1) {
            throw ApiException.invalidArgument(
                    "请求参数不合法：pageSize 必须在 1 到 100 之间",
                    List.of(new ErrorDetail("pageSize", "OUT_OF_RANGE", "MIN_VALUE_VIOLATED", "pageSize 不能小于 1"))
            );
        }
        if (pageSize > MAX_PAGE_SIZE) {
            throw ApiException.invalidArgument(
                    "请求参数不合法：pageSize 必须在 1 到 100 之间",
                    List.of(new ErrorDetail("pageSize", "OUT_OF_RANGE", "MAX_VALUE_EXCEEDED", "pageSize 不能超过 100"))
            );
        }
        return PageRequest.of(page - 1, pageSize, sort);
    }
}
