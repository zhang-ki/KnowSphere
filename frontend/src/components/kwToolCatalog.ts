export type KwToolCategory = 'retrieval' | 'discovery' | 'evolution';

export interface KwToolMeta {
  name: string;
  label: string;
  category: KwToolCategory;
  categoryLabel: string;
  description: string;
}

export const KW_TOOL_CATALOG: readonly KwToolMeta[] = [
  // 6 Retrieval tools
  {
    name: 'hybrid',
    label: '混合检索',
    category: 'retrieval',
    categoryLabel: '多通道检索',
    description: '融合 BM25、向量语义、符号与知识图谱的多通道混合检索',
  },
  {
    name: 'bm25',
    label: 'BM25 关键词检索',
    category: 'retrieval',
    categoryLabel: '多通道检索',
    description: '基于词项频率与精确词汇匹配的全文检索',
  },
  {
    name: 'dense',
    label: '向量语义检索',
    category: 'retrieval',
    categoryLabel: '多通道检索',
    description: '基于稠密向量的语义相似度检索',
  },
  {
    name: 'symbol',
    label: '代码符号检索',
    category: 'retrieval',
    categoryLabel: '多通道检索',
    description: '针对类、函数、方法与模块标识符的代码符号检索',
  },
  {
    name: 'entity',
    label: '实体检索',
    category: 'retrieval',
    categoryLabel: '多通道检索',
    description: '检索知识图谱中的核心实体节点与属性',
  },
  {
    name: 'graph',
    label: '图谱多跳检索',
    category: 'retrieval',
    categoryLabel: '多通道检索',
    description: '沿实体关系与调用边进行多跳图谱路径探索',
  },
  // 4 Discovery & Reading tools
  {
    name: 'list_sources',
    label: '来源目录浏览',
    category: 'discovery',
    categoryLabel: '探索与精读',
    description: '列出当前授权范围内的知识来源、类型、文件数与版本概览',
  },
  {
    name: 'get_document_outline',
    label: '文档/代码大纲',
    category: 'discovery',
    categoryLabel: '探索与精读',
    description: '读取文档标题层级或 Python 模块类/函数结构大纲',
  },
  {
    name: 'read_context',
    label: '上下文精读',
    category: 'discovery',
    categoryLabel: '探索与精读',
    description: '围绕证据片段或指定行号/页码区间读取父块与邻近完整上下文',
  },
  {
    name: 'grep_text',
    label: '精确文本匹配',
    category: 'discovery',
    categoryLabel: '探索与精读',
    description: '按字面量或正则表达式在源码与文档中精确搜索匹配行',
  },
  // 3 Evolution & Call-Graph tools
  {
    name: 'list_source_revisions',
    label: '修订历史查询',
    category: 'evolution',
    categoryLabel: '版本演化与调用链',
    description: '查询来源的历史修订版本、Commit SHA、分支/标签与导入时间',
  },
  {
    name: 'diff_versions',
    label: '五层版本对比',
    category: 'evolution',
    categoryLabel: '版本演化与调用链',
    description: '执行文件、文本 Hunk、AST 结构、调用关系与语义总结的五层版本 Diff',
  },
  {
    name: 'trace_call_graph',
    label: '调用链追踪',
    category: 'evolution',
    categoryLabel: '版本演化与调用链',
    description: '跨文件追踪 Python 符号的上游调用方（callers）与下游被调用方（callees）',
  },
] as const;

const KW_TOOL_MAP = new Map<string, KwToolMeta>(
  KW_TOOL_CATALOG.map((item) => [item.name.toLowerCase(), item])
);

export function getKwToolMeta(toolName: string): KwToolMeta {
  const normalized = toolName.trim().toLowerCase();
  const known = KW_TOOL_MAP.get(normalized);
  if (known) {
    return known;
  }
  return {
    name: toolName,
    label: toolName,
    category: 'discovery',
    categoryLabel: '扩展工具',
    description: `KnowledgeWeaver 工具调用：${toolName}`,
  };
}
