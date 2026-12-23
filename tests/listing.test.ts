import { describe, expect, it } from "vitest";

import { buildEpub } from "../src/vendor/kit-app/epub-exporter/core/epub-builder";
import { einbettungen, navTitel, pruefeReihenfolge, schriftImClip, seiteAusEpub, zipLesen } from "../scripts/listing-kern";

const buch = () =>
  zipLesen(
    buildEpub({
      metadata: { title: "Salt Marsh", authors: [], language: "en", identifier: "urn:uuid:test" },
      chapters: [
        { title: "Tide Line", xhtml: '<p><img src="images/a.png" alt="x"/></p>', sourcePath: "Tide Line.md" },
        { title: "Heron's & Co", xhtml: "<p>b</p>", sourcePath: "b.md" },
      ],
      images: [{ id: "img-a", href: "images/a.png", mediaType: "image/png", data: new Uint8Array([1, 2, 3]) }],
      css: "body { color: #123456; }",
    }),
  );

describe("listing-kern", () => {
  it("liest die Titel des Inhaltsverzeichnisses in ihrer Reihenfolge", () => {
    expect(navTitel(buch())).toEqual(["Tide Line", "Heron's & Co"]);
  });

  it("setzt Stilblatt und Bilder der Datei in die Seite ein", () => {
    const seite = seiteAusEpub(buch(), "chapter-01.xhtml", 20);
    expect(seite).toContain("color: #123456");
    expect(seite).toContain('src="data:image/png;base64,AQID"');
    expect(seite).not.toContain("styles/book.css");
    expect(() => seiteAusEpub(buch(), "chapter-09.xhtml", 20)).toThrow("fehlt");
  });

  it("nimmt nur ganze Embed-Zeilen und wird bei anderer Reihenfolge rot", () => {
    const soll = einbettungen("---\nepub: true\n---\n![[B]]\ntext ![[C]]\n![[A]]\n");
    expect(soll).toEqual(["B", "A"]);
    expect(() => pruefeReihenfolge(soll, { nav: ["B", "A"] })).not.toThrow();
    expect(() => pruefeReihenfolge(soll, { nav: ["A", "B"] })).toThrow("nav: A, B");
  });

  it("rechnet die Schrift im Clip an der engeren Seite", () => {
    expect(schriftImClip(39, 2400, 990)).toBeCloseTo(27.1, 1);
  });
});
