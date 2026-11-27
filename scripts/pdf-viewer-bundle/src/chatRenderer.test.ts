// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import { renderChatMarkdown } from "./chatRenderer";

describe("renderChatMarkdown", () => {
  it("renders basic Markdown, lists, and code", () => {
    const html = renderChatMarkdown("**Bold**\n\n- one\n- two\n\n```js\nconst x = 1;\n```");

    expect(html).toContain("<strong>Bold</strong>");
    expect(html).toContain("<li>one</li>");
    expect(html).toContain("<code");
    expect(html).toContain("const x = 1;");
  });

  it("renders inline and block math with KaTeX", () => {
    const html = renderChatMarkdown("Inline $x^2$.\n\n$$\\sum_{i=1}^{n} i$$");

    expect(html.match(/class="katex"/g)?.length).toBeGreaterThanOrEqual(2);
    expect(html).toContain("katex-display");
  });

  it("removes executable HTML and unsafe URLs", () => {
    const html = renderChatMarkdown(
      '<img src="x" onerror="alert(1)"><script>alert(2)</script>[bad](javascript:alert(3))',
    );

    expect(html).not.toContain("onerror");
    expect(html).not.toContain("<script");
    expect(html).not.toContain("javascript:");
  });

  it("opens safe links without giving them opener access", () => {
    const html = renderChatMarkdown("[Docs](https://example.com/docs)");

    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it("keeps malformed math as literal text", () => {
    const source = "Keep $\\definitelyNotACommand{1}$ readable.";

    expect(renderChatMarkdown(source)).toContain("\\definitelyNotACommand{1}");
  });
});
