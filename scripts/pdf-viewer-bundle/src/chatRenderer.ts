import DOMPurify from "dompurify";
import katex from "katex";
import { marked } from "marked";

interface MathToken {
  source: string;
  expression: string;
  displayMode: boolean;
}

export function renderChatMarkdown(source: string): string {
  const tokens: MathToken[] = [];
  const tokenized = tokenizeMath(source, tokens);
  const rawHTML = marked.parse(tokenized, { async: false });
  const sanitized = DOMPurify.sanitize(rawHTML);
  const template = document.createElement("template");
  template.innerHTML = sanitized;

  replaceMathTokens(template.content, tokens);
  for (const link of template.content.querySelectorAll<HTMLAnchorElement>("a[href]")) {
    if (link.protocol === "http:" || link.protocol === "https:") {
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    }
  }
  return template.innerHTML;
}

function tokenizeMath(source: string, tokens: MathToken[]): string {
  const blockTokenized = source.replace(/\$\$([\s\S]+?)\$\$/g, (match, expression: string) => (
    makeToken(tokens, match, expression, true)
  ));
  return blockTokenized.replace(
    /(?<!\\)\$([^$\n]+?)(?<!\\)\$/g,
    (match, expression: string) => makeToken(tokens, match, expression, false),
  );
}

function makeToken(
  tokens: MathToken[],
  source: string,
  expression: string,
  displayMode: boolean,
): string {
  const index = tokens.push({ source, expression, displayMode }) - 1;
  return `\uE000MATH${index}\uE001`;
}

function replaceMathTokens(root: DocumentFragment, tokens: MathToken[]): void {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  while (walker.nextNode()) {
    textNodes.push(walker.currentNode as Text);
  }

  const tokenPattern = /\uE000MATH(\d+)\uE001/g;
  for (const textNode of textNodes) {
    if (!textNode.data.includes("\uE000MATH")) {
      continue;
    }
    const fragment = document.createDocumentFragment();
    let cursor = 0;
    for (const match of textNode.data.matchAll(tokenPattern)) {
      const start = match.index;
      const index = Number(match[1]);
      const token = tokens[index];
      if (token === undefined) {
        continue;
      }
      fragment.append(textNode.data.slice(cursor, start));
      fragment.append(renderMath(token));
      cursor = start + match[0].length;
    }
    fragment.append(textNode.data.slice(cursor));
    textNode.replaceWith(fragment);
  }
}

function renderMath(token: MathToken): Node {
  try {
    const span = document.createElement("span");
    span.className = token.displayMode ? "math-block" : "math-inline";
    span.innerHTML = katex.renderToString(token.expression, {
      displayMode: token.displayMode,
      throwOnError: true,
      output: "htmlAndMathml",
    });
    return span;
  } catch {
    return document.createTextNode(token.source);
  }
}
