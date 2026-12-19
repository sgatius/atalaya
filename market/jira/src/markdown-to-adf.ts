import { marked, type Token, type Tokens } from "marked";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface AdfMark {
  type: string;
  attrs?: Record<string, unknown>;
}

export interface AdfNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: AdfNode[];
  marks?: AdfMark[];
  text?: string;
}

export interface AdfDocument {
  version: 1;
  type: "doc";
  content: AdfNode[];
}

// ─── Inline ───────────────────────────────────────────────────────────────────

function textNode(text: string, marks: AdfMark[]): AdfNode[] {
  // ADF rejects empty text nodes
  if (!text) return [];

  // The code mark can only be combined with link
  const validMarks = marks.some((mark) => mark.type === "code")
    ? marks.filter((mark) => mark.type === "code" || mark.type === "link")
    : marks;

  return validMarks.length > 0
    ? [{ type: "text", text, marks: validMarks }]
    : [{ type: "text", text }];
}

function inlineToAdf(tokens: Token[] = [], marks: AdfMark[] = []): AdfNode[] {
  return tokens.flatMap((token): AdfNode[] => {
    switch (token.type) {
      case "strong":
        return inlineToAdf((token as Tokens.Strong).tokens, [...marks, { type: "strong" }]);
      case "em":
        return inlineToAdf((token as Tokens.Em).tokens, [...marks, { type: "em" }]);
      case "del":
        return inlineToAdf((token as Tokens.Del).tokens, [...marks, { type: "strike" }]);
      case "codespan":
        return textNode((token as Tokens.Codespan).text, [...marks, { type: "code" }]);
      case "link":
        return inlineToAdf((token as Tokens.Link).tokens, [
          ...marks,
          { type: "link", attrs: { href: (token as Tokens.Link).href } },
        ]);
      case "image": {
        // External images need media nodes that Jira may not resolve: keep them as links
        const image = token as Tokens.Image;
        return textNode(image.text || image.href, [
          ...marks,
          { type: "link", attrs: { href: image.href } },
        ]);
      }
      case "br":
        return [{ type: "hardBreak" }];
      case "escape":
        // `\*` → `*` literal (sin la barra)
        return textNode((token as Tokens.Escape).text, marks);
      case "text": {
        const text = token as Tokens.Text;
        // A single line break in Markdown is just a space
        return text.tokens
          ? inlineToAdf(text.tokens, marks)
          : textNode(text.text.replace(/\s*\n\s*/g, " "), marks);
      }
      case "checkbox":
        // The list item already renders its task state
        return [];
      default:
        return textNode(token.raw, marks);
    }
  });
}

function paragraph(content: AdfNode[]): AdfNode {
  return { type: "paragraph", content };
}

// ─── Blocks ───────────────────────────────────────────────────────────────────

function listItemToAdf(item: Tokens.ListItem): AdfNode {
  const content: AdfNode[] = [];
  const inline: AdfNode[] = [];

  const flushInline = () => {
    if (inline.length > 0) content.push(paragraph(inline.splice(0)));
  };

  for (const token of item.tokens) {
    if (token.type === "text" || token.type === "checkbox") {
      inline.push(...inlineToAdf([token]));
    } else {
      flushInline();
      content.push(...blocksToAdf([token]));
    }
  }
  flushInline();

  if (item.task) {
    const prefix = { type: "text", text: item.checked ? "☑ " : "☐ " };
    const first = content[0];
    if (first?.type === "paragraph") {
      first.content = [prefix, ...(first.content || [])];
    } else {
      content.unshift(paragraph([prefix]));
    }
  }

  // A list item must have at least one block
  return { type: "listItem", content: content.length > 0 ? content : [paragraph([])] };
}

function tableCellToAdf(cell: Tokens.TableCell, type: "tableHeader" | "tableCell"): AdfNode {
  return { type, content: [paragraph(inlineToAdf(cell.tokens))] };
}

function blocksToAdf(tokens: Token[]): AdfNode[] {
  return tokens.flatMap((token): AdfNode[] => {
    switch (token.type) {
      case "space":
        return [];
      case "heading": {
        const heading = token as Tokens.Heading;
        return [
          {
            type: "heading",
            attrs: { level: heading.depth },
            content: inlineToAdf(heading.tokens),
          },
        ];
      }
      case "paragraph":
        return [paragraph(inlineToAdf((token as Tokens.Paragraph).tokens))];
      case "text": {
        const text = token as Tokens.Text;
        return [paragraph(text.tokens ? inlineToAdf(text.tokens) : textNode(text.text, []))];
      }
      case "code": {
        const code = token as Tokens.Code;
        const language = code.lang?.trim().split(/\s+/)[0];
        return [
          {
            type: "codeBlock",
            ...(language ? { attrs: { language } } : {}),
            content: textNode(code.text, []),
          },
        ];
      }
      case "blockquote":
        return [{ type: "blockquote", content: blocksToAdf((token as Tokens.Blockquote).tokens) }];
      case "hr":
        return [{ type: "rule" }];
      case "list": {
        const list = token as Tokens.List;
        const start = Number(list.start);
        return [
          {
            type: list.ordered ? "orderedList" : "bulletList",
            ...(list.ordered && start > 1 ? { attrs: { order: start } } : {}),
            content: list.items.map(listItemToAdf),
          },
        ];
      }
      case "table": {
        const table = token as Tokens.Table;
        return [
          {
            type: "table",
            content: [
              {
                type: "tableRow",
                content: table.header.map((cell) => tableCellToAdf(cell, "tableHeader")),
              },
              ...table.rows.map((row) => ({
                type: "tableRow",
                content: row.map((cell) => tableCellToAdf(cell, "tableCell")),
              })),
            ],
          },
        ];
      }
      default: {
        // Raw HTML and unknown blocks are kept as literal text
        const text = token.raw.trim();
        return text ? [paragraph(textNode(text, []))] : [];
      }
    }
  });
}

// ─── Public API ───────────────────────────────────────────────────────────────

export function markdownToAdf(markdown: string): AdfDocument {
  return {
    version: 1,
    type: "doc",
    content: blocksToAdf(marked.lexer(markdown, { gfm: true })),
  };
}
