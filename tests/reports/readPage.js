import { PDFArray, decodePDFRawStream } from "pdf-lib";

export function readPage(page) {
  const contents = page.node.Contents();
  const streams = contents instanceof PDFArray ? contents.asArray().map((ref) => page.doc.context.lookup(ref)) : [contents];
  const operators = streams.map((stream) => Buffer.from(decodePDFRawStream(stream).decode()).toString()).join("\n");
  const decode = new TextDecoder("windows-1252");
  const text = [...operators.matchAll(/<([0-9A-F]+)> Tj/g)].map(([, hex]) => decode.decode(Buffer.from(hex, "hex"))).join("\n");
  return { operators, text };
}
