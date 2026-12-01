import { prepareInstitutionalReport } from "./reportData";

export async function generateInstitutionalReport({ applied, issuedAt = Date.now(), synthetic = false }) {
  const report = prepareInstitutionalReport({ applied, issuedAt, synthetic });
  const { renderInstitutionalReport } = await import("./pdf/renderReport");
  const bytes = await renderInstitutionalReport(report);
  return { bytes, filename: report.metadata.filename };
}

export function downloadInstitutionalReport({ bytes, filename }) {
  const link = document.createElement("a");
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
  try {
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
