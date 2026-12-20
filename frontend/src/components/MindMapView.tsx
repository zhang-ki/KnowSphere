import React, { useMemo, useState } from 'react';
import pageStyles from '../pages/Pages.module.css';
import {
  countMindMapNodes,
  mindMapToMarkdown,
  type MindMapNode,
  type MindMapSourceLink,
} from '../utils/mindMap';
import { IconBookmark, IconCheck, IconCopy, IconMaximize } from './Icons';
import { Modal } from './Modal';
import styles from './NotebookWorkspace.module.css';

export interface MindMapViewProps {
  root: MindMapNode;
  subtitle?: string;
  onSelectSourceLink?: (link: MindMapSourceLink) => void;
  onSaveAsNote?: (title: string, markdown: string) => void;
  testId?: string;
}

function kindClass(kind: MindMapNode['kind']): string {
  if (kind === 'root') return styles.mindMapNodeRoot ?? '';
  if (kind === 'kb') return styles.mindMapNodeKb ?? '';
  if (kind === 'resource') return styles.mindMapNodeResource ?? '';
  if (kind === 'section') return styles.mindMapNodeSection ?? '';
  return styles.mindMapNodeTopic ?? '';
}

interface BranchProps {
  node: MindMapNode;
  depth: number;
  collapsedIds: Readonly<Record<string, boolean>>;
  onToggleCollapse: (nodeId: string) => void;
  onSelectSourceLink?: (link: MindMapSourceLink) => void;
}

function MindMapBranch({
  node,
  depth,
  collapsedIds,
  onToggleCollapse,
  onSelectSourceLink,
}: BranchProps): React.ReactElement {
  const hasChildren = node.children.length > 0;
  const isCollapsed = Boolean(collapsedIds[node.id]);

  return (
    <div className={styles.mindMapNodeRow} data-testid={`mindmap-node-${node.id}`}>
      <div className={`${styles.mindMapNodeBox} ${kindClass(node.kind)}`}>
        {node.sourceLink && onSelectSourceLink ? (
          <button
            type="button"
            className={styles.mindMapNodeLinkBtn}
            title={`点击在右侧预览「${node.label}」原文`}
            onClick={() => onSelectSourceLink(node.sourceLink!)}
          >
            {node.label}
          </button>
        ) : (
          <span className={styles.mindMapNodeStaticLabel} title={node.label}>
            {node.label}
          </span>
        )}
        {node.meta ? <span className={styles.mindMapNodeMeta}>{node.meta}</span> : null}
      </div>

      {hasChildren ? (
        <button
          type="button"
          className={styles.mindMapToggleBtn}
          aria-expanded={!isCollapsed}
          aria-label={`${isCollapsed ? '展开' : '折叠'} ${node.label}`}
          data-testid={`mindmap-toggle-${node.id}`}
          onClick={() => onToggleCollapse(node.id)}
        >
          {isCollapsed ? `+${node.children.length}` : '−'}
        </button>
      ) : null}

      {hasChildren && !isCollapsed ? (
        <>
          <span className={styles.mindMapConnectorOut} aria-hidden="true" />
          <div
            className={`${styles.mindMapChildren} ${
              node.children.length === 1 ? styles.mindMapChildrenSingle : ''
            }`}
          >
            {node.children.map((child) => (
              <div key={child.id} className={styles.mindMapChildItem}>
                <MindMapBranch
                  node={child}
                  depth={depth + 1}
                  collapsedIds={collapsedIds}
                  onToggleCollapse={onToggleCollapse}
                  onSelectSourceLink={onSelectSourceLink}
                />
              </div>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}

function collectDefaultCollapsed(node: MindMapNode, depth: number, acc: Record<string, boolean>): void {
  if (depth >= 2 && node.children.length > 0) {
    acc[node.id] = true;
  }
  for (const child of node.children) {
    collectDefaultCollapsed(child, depth + 1, acc);
  }
}

export function MindMapView({
  root,
  subtitle,
  onSelectSourceLink,
  onSaveAsNote,
  testId = 'studio-mindmap-view',
}: MindMapViewProps): React.ReactElement {
  const [collapsedIds, setCollapsedIds] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    collectDefaultCollapsed(root, 0, initial);
    return initial;
  });
  const [zoom, setZoom] = useState(1);
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);
  const [expandedModalOpen, setExpandedModalOpen] = useState(false);

  const totalNodes = useMemo(() => countMindMapNodes(root), [root]);
  const markdownText = useMemo(() => mindMapToMarkdown(root), [root]);

  const handleToggleCollapse = (nodeId: string) => {
    setCollapsedIds((prev) => ({ ...prev, [nodeId]: !prev[nodeId] }));
  };

  const handleExpandAll = () => {
    setCollapsedIds({});
  };

  const handleCollapseToTop = () => {
    const next: Record<string, boolean> = {};
    for (const child of root.children) {
      if (child.children.length > 0) {
        next[child.id] = true;
      }
    }
    setCollapsedIds(next);
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard?.writeText(markdownText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard unavailability
    }
  };

  const handleSave = () => {
    if (!onSaveAsNote) return;
    onSaveAsNote(`思维导图 · ${root.label}`, markdownText);
    setSaved(true);
    setTimeout(() => setSaved(false), 1800);
  };

  const renderCanvas = (expanded: boolean) => (
    <div
      className={`${styles.mindMapCanvas} ${expanded ? styles.mindMapCanvasExpanded : ''}`}
      data-testid={expanded ? `${testId}-modal-canvas` : `${testId}-canvas`}
    >
      <div
        className={styles.mindMapScaleWrap}
        style={zoom === 1 ? undefined : { transform: `scale(${zoom})` }}
      >
        <MindMapBranch
          node={root}
          depth={0}
          collapsedIds={collapsedIds}
          onToggleCollapse={handleToggleCollapse}
          onSelectSourceLink={
            onSelectSourceLink
              ? (link) => {
                  setExpandedModalOpen(false);
                  onSelectSourceLink(link);
                }
              : undefined
          }
        />
      </div>
    </div>
  );

  return (
    <div style={{ display: 'grid', gap: 8 }} data-testid={testId}>
      <div className={styles.mindMapToolbar}>
        <span className={pageStyles.hint} style={{ fontSize: '0.73rem' }}>
          {subtitle ? `${subtitle} · ` : ''}共 {totalNodes} 个节点
        </span>
        <div className={styles.mindMapActionGroup}>
          <button
            type="button"
            className={styles.tinyLinkBtn}
            onClick={handleExpandAll}
          >
            展开全部
          </button>
          <button
            type="button"
            className={styles.tinyLinkBtn}
            onClick={handleCollapseToTop}
          >
            仅看主干
          </button>
          <button
            type="button"
            className={styles.tinyLinkBtn}
            aria-label="缩小思维导图"
            onClick={() => setZoom((z) => Math.max(0.7, Number((z - 0.1).toFixed(2))))}
          >
            −
          </button>
          <span style={{ fontSize: '0.71rem', color: 'var(--color-text-muted)' }}>
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            className={styles.tinyLinkBtn}
            aria-label="放大思维导图"
            onClick={() => setZoom((z) => Math.min(1.3, Number((z + 0.1).toFixed(2))))}
          >
            +
          </button>
        </div>
      </div>

      {renderCanvas(false)}

      <div className={styles.mindMapToolbar}>
        <div className={styles.mindMapActionGroup}>
          <button
            type="button"
            className={pageStyles.subtleActionBtn}
            onClick={() => void handleCopy()}
          >
            {copied ? <IconCheck size={12} /> : <IconCopy size={12} />}
            <span>{copied ? '已复制' : '复制大纲'}</span>
          </button>
          {onSaveAsNote ? (
            <button
              type="button"
              className={pageStyles.subtleActionBtn}
              data-testid="mindmap-save-note-btn"
              onClick={handleSave}
            >
              {saved ? <IconCheck size={12} /> : <IconBookmark size={12} />}
              <span>{saved ? '已存笔记' : '存为笔记'}</span>
            </button>
          ) : null}
        </div>
        <button
          type="button"
          className={pageStyles.subtleActionBtn}
          data-testid="mindmap-expand-modal-btn"
          onClick={() => setExpandedModalOpen(true)}
        >
          <IconMaximize size={12} />
          <span>放大查看</span>
        </button>
      </div>

      <Modal
        open={expandedModalOpen}
        title={`思维导图 · ${root.label}`}
        onClose={() => setExpandedModalOpen(false)}
        testId="mindmap-fullscreen-modal"
      >
        <div style={{ display: 'grid', gap: 10 }}>
          <div className={styles.mindMapToolbar}>
            <span className={pageStyles.hint}>
              点击带有章节定位的节点可直接跳转至右侧原文片段。
            </span>
            <div className={styles.mindMapActionGroup}>
              <button type="button" className={pageStyles.btnGhost} onClick={handleExpandAll}>
                展开全部
              </button>
              <button type="button" className={pageStyles.btnGhost} onClick={handleCollapseToTop}>
                仅看主干
              </button>
            </div>
          </div>
          {renderCanvas(true)}
        </div>
      </Modal>
    </div>
  );
}
