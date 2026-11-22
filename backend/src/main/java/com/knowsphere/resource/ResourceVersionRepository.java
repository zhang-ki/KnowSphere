package com.knowsphere.resource;

import java.util.List;
import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface ResourceVersionRepository extends JpaRepository<ResourceVersionEntity, UUID> {

    Page<ResourceVersionEntity> findByResourceIdOrderByVersionNoDesc(UUID resourceId, Pageable pageable);

    @Query("SELECT COALESCE(MAX(rv.versionNo), 0) FROM ResourceVersionEntity rv WHERE rv.resourceId = :resourceId")
    int findMaxVersionNo(@Param("resourceId") UUID resourceId);

    List<ResourceVersionEntity> findByResourceId(UUID resourceId);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("""
            UPDATE ResourceVersionEntity rv
            SET rv.status = :deletedStatus
            WHERE rv.resourceId = :resourceId
              AND rv.status <> :deletedStatus
            """)
    int markAllDeletedByResourceId(
            @Param("resourceId") UUID resourceId,
            @Param("deletedStatus") ResourceVersionStatus deletedStatus
    );
}
