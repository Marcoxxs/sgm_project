import { prepareInstitutionalReport } from "./reportData";

export async function generateInstitutionalReport({ applied, issuedAt = Date.now(), synthetic = false }) {
  const report = prepareInstitutionalReport({ applied, issuedAt, synthetic });
  const { renderInstitutionalReport } = await import("./pdf/renderReport");
  const bytes = await renderInstitutionalReport(report);
  return { bytes, filename: report.metadata.filename };
}

export function downloadInstitutionalReport({ bytes, filename }) {
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
