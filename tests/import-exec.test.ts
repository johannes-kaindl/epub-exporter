// tests/import-exec.test.ts
import { describe, it, expect } from "vitest";
import { executeImport, ImportPort } from "../src/obsidian/import";
import { buildImportPlan } from "../src/core/import-plan";

class FakeImportPort implements ImportPort {
  created = new Map<string, string>();
  constructor(private existing: string[] = [], private failure: string | null = null) {}
  async createNote(folder: string, name: string, content: string) {
    const path = `${folder}/${name}.md`;
    if (this.failure) return { ok: false as const, code: "error" as const, path, message: this.failure };
    if (this.existing.includes(path)) return { ok: false as const, code: "exists" as const, path, message: `${path} already exists` };
    this.created.set(path, content);
    return { ok: true as const, file: { path } as never, path };
  }
}

describe("executeImport", () => {
  it("creates the folder note with frontmatter + spine", async () => {
    const port = new FakeImportPort();
    const plan = buildImportPlan("My Book", ["01 Intro", "02 Body"], "en");
    const res = await executeImport(port, "folder/My Book", plan);
    expect(res.created).toBe(true);
    const content = port.created.get("folder/My Book/My Book.md")!;
    expect(content).toContain("epub: true");
    expect(content).toContain("![[01 Intro]]");
    expect(content).toContain("![[02 Body]]");
  });

  it("refuses to overwrite an existing folder note", async () => {
    const port = new FakeImportPort(["folder/My Book/My Book.md"]);
    const plan = buildImportPlan("My Book", ["a"], "en");
    const res = await executeImport(port, "folder/My Book", plan);
    expect(res.created).toBe(false);
    expect(port.created.size).toBe(0);
  });

  it("throws when the note cannot be created, instead of reporting an existing one", async () => {
    const plan = buildImportPlan("My Book", ["a"], "en");
    await expect(executeImport(new FakeImportPort([], "disk full"), "folder/My Book", plan)).rejects.toThrow("disk full");
  });
});
