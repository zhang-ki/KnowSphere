import type { KnowledgeBase, OutlineEntryItem, Resource, ResourceOutlineResponse } from '../api/types';

export interface MindMapSourceLink {
  resourceId: string;
  knowledgeBaseId: string;
  resourceName: string;
  relativePath?: string | null;
  page?: number | null;
  lineStart?: number | null;
  lineEnd?: number | null;
  evidenceId?: string | null;
}

export interface MindMapNode {
  id: string;
  label: string;
  meta?: string;
  kind: 'root' | 'kb' | 'resource' | 'section' | 'topic';
  children: MindMapNode[];
  sourceLink?: MindMapSourceLink;
}

function buildEntryMeta(entry: OutlineEntryItem): string | undefined {
  if (entry.page) {
    return `第 ${entry.page} 页`;
  }
  if (entry.lineStart) {
    return entry.lineEnd && entry.lineEnd !== entry.lineStart
      ? `L${entry.lineStart}–${entry.lineEnd}`
      : `L${entry.lineStart}`;
  }
  if (entry.kind && entry.kind !== 'heading') {
    return entry.kind;
  }
  return undefined;
}

function nestOutlineEntries(
  entries: readonly OutlineEntryItem[],
  resource: Resource,
  relativePath: string,
  maxEntries = 18
): MindMapNode[] {
  const roots: MindMapNode[] = [];
  const stack: Array<{ level: number; node: MindMapNode }> = [];
  const sliced = entries.slice(0, maxEntries);

  for (let i = 0; i < sliced.length; i += 1) {
    const entry = sliced[i]!;
    const level = Math.max(1, entry.level || 1);
    const node: MindMapNode = {
      id: `sec-${resource.id}-${entry.structureId}-${i}`,
      label: entry.title.trim() || '未命名章节',
      meta: buildEntryMeta(entry),
      kind: 'section',
      children: [],
      sourceLink: {
        resourceId: resource.id,
        knowledgeBaseId: resource.knowledgeBaseId,
        resourceName: resource.displayName,
        relativePath,
        page: entry.page ?? null,
        lineStart: entry.lineStart ?? null,
        lineEnd: entry.lineEnd ?? null,
        evidenceId: entry.evidenceId ?? null,
      },
    };

    while (stack.length > 0 && stack[stack.length - 1]!.level >= level) {
      stack.pop();
    }
    if (stack.length === 0) {
      roots.push(node);
    } else {
      stack[stack.length - 1]!.node.children.push(node);
    }
    stack.push({ level, node });
  }

  return roots;
}

export function buildOutlineMindMap(options: {
  rootTitle: string;
  knowledgeBases: readonly KnowledgeBase[];
  resourcesByKb: Readonly<Record<string, readonly Resource[]>>;
  outlinesByResource: Readonly<Record<string, ResourceOutlineResponse>>;
}): MindMapNode {
  const { rootTitle, knowledgeBases, resourcesByKb, outlinesByResource } = options;

  const kbNodes: MindMapNode[] = knowledgeBases.map((kb) => {
    const kbResources = (resourcesByKb[kb.id] ?? []).filter(
      (res) => res.status !== 'DELETED' && res.status !== 'ARCHIVED'
    );

    const resourceNodes: MindMapNode[] = kbResources.slice(0, 12).map((resource) => {
      const outline = outlinesByResource[resource.id];
      const children: MindMapNode[] = [];

      if (outline && outline.documents.length > 0) {
        if (outline.documents.length === 1) {
          const doc = outline.documents[0]!;
          children.push(...nestOutlineEntries(doc.entries, resource, doc.relativePath));
        } else {
          for (const doc of outline.documents.slice(0, 6)) {
            const docChildren = nestOutlineEntries(doc.entries, resource, doc.relativePath, 8);
            children.push({
              id: `doc-${resource.id}-${doc.documentId}`,
              label: doc.relativePath,
              meta: doc.pageCount ? `${doc.pageCount} 页` : doc.lineCount ? `${doc.lineCount} 行` : undefined,
              kind: 'section',
              children: docChildren,
              sourceLink: {
                resourceId: resource.id,
                knowledgeBaseId: resource.knowledgeBaseId,
                resourceName: resource.displayName,
                relativePath: doc.relativePath,
              },
            });
          }
        }
      }

      const typeLabel =
        resource.type === 'GIT_REPOSITORY'
          ? '代码仓库'
          : resource.type === 'WEB_PAGE'
            ? '网页'
            : '文档';

      return {
        id: `res-${resource.id}`,
        label: resource.displayName,
        meta:
          children.length > 0
            ? `${typeLabel} · ${children.length} 节`
            : resource.agentSyncStatus === 'SYNCED'
              ? typeLabel
              : `${typeLabel} · 待索引`,
        kind: 'resource',
        children,
        sourceLink: {
          resourceId: resource.id,
          knowledgeBaseId: resource.knowledgeBaseId,
          resourceName: resource.displayName,
          relativePath: resource.latestVersion?.fileName ?? null,
        },
      };
    });

    return {
      id: `kb-${kb.id}`,
      label: kb.name,
      meta: `${kbResources.length || kb.searchableResourceCount || 0} 份来源`,
      kind: 'kb',
      children: resourceNodes,
    };
  });

  return {
    id: 'root-outline',
    label: rootTitle.trim() || '当前资料结构图',
    meta: `${knowledgeBases.length} 个知识库`,
    kind: 'root',
    children: kbNodes,
  };
}

function stripMarkdownFormatting(text: string): string {
  return text
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .trim();
}

export function parseMarkdownToMindMap(rootTitle: string, markdown: string): MindMapNode {
  const root: MindMapNode = {
    id: 'root-ai',
    label: rootTitle.trim() || '主题思维导图',
    kind: 'root',
    children: [],
  };

  const lines = markdown.split(/\r?\n/);
  const stack: Array<{ depth: number; node: MindMapNode }> = [{ depth: 0, node: root }];
  let currentHeadingDepth = 0;
  let seq = 0;
  let inCodeFence = false;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (trimmed.startsWith('```')) {
      inCodeFence = !inCodeFence;
      continue;
    }
    if (inCodeFence || !trimmed || /^[-*_]{3,}$/.test(trimmed)) {
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,5})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1]!.length;
      const label = stripMarkdownFormatting(headingMatch[2]!);
      if (!label) continue;
      // If the very first H1 duplicates or acts as the root title when root has no children yet
      if (level === 1 && root.children.length === 0 && seq === 0) {
        root.label = label;
        currentHeadingDepth = 0;
        continue;
      }
      const depth = level;
      currentHeadingDepth = depth;
      seq += 1;
      const node: MindMapNode = {
        id: `topic-${seq}`,
        label,
        kind: depth <= 2 ? 'kb' : 'topic',
        children: [],
      };
      while (stack.length > 1 && stack[stack.length - 1]!.depth >= depth) {
        stack.pop();
      }
      stack[stack.length - 1]!.node.children.push(node);
      stack.push({ depth, node });
      continue;
    }

    const bulletMatch = rawLine.match(/^(\s*)(?:[-*+]|\d+[.)])\s+(.+)$/);
    if (bulletMatch) {
      const indentSpaces = bulletMatch[1]!.replace(/\t/g, '  ').length;
      const listLevel = Math.floor(indentSpaces / 2) + 1;
      const depth = Math.max(1, currentHeadingDepth) + listLevel;
      const label = stripMarkdownFormatting(bulletMatch[2]!);
      if (!label) continue;
      seq += 1;
      const node: MindMapNode = {
        id: `topic-${seq}`,
        label,
        kind: 'topic',
        children: [],
      };
      while (stack.length > 1 && stack[stack.length - 1]!.depth >= depth) {
        stack.pop();
      }
      stack[stack.length - 1]!.node.children.push(node);
      stack.push({ depth, node });
    }
  }

  // Fallback: if the model returned plain paragraphs without headings/bullets, break sentences into branches
  if (root.children.length === 0 && markdown.trim()) {
    const paragraphs = markdown
      .split(/\n{2,}/)
      .map((p) => stripMarkdownFormatting(p.replace(/\s+/g, ' ')))
      .filter(Boolean)
      .slice(0, 8);
    paragraphs.forEach((p, idx) => {
      root.children.push({
        id: `topic-p-${idx + 1}`,
        label: p.length > 90 ? `${p.slice(0, 90)}…` : p,
        kind: 'topic',
        children: [],
      });
    });
  }

  return root;
}

export function mindMapToMarkdown(root: MindMapNode): string {
  const lines: string[] = [`# ${root.label}`, ''];
  const walk = (nodes: readonly MindMapNode[], depth: number) => {
    for (const node of nodes) {
      const meta = node.meta ? `（${node.meta}）` : '';
      if (depth === 0) {
        lines.push(`## ${node.label}${meta}`);
      } else {
        const indent = '  '.repeat(depth - 1);
        lines.push(`${indent}- ${node.label}${meta}`);
      }
      if (node.children.length > 0) {
        walk(node.children, depth + 1);
      }
    }
  };
  walk(root.children, 0);
  return `${lines.join('\n')}\n`;
}

export function countMindMapNodes(root: MindMapNode): number {
  let total = 1;
  for (const child of root.children) {
    total += countMindMapNodes(child);
  }
  return total;
}
