import * as yauzl from "yauzl";

const REQUIRED_ZIP_ENTRIES = ["[Content_Types].xml", "xl/workbook.xml"];
const MAX_ARCHIVE_ENTRIES = 2_000;
const MAX_UNCOMPRESSED_BYTES = 50 * 1024 * 1024;
const MAX_CONTENT_TYPES_BYTES = 1 * 1024 * 1024;

export class XlsxContainerError extends Error {
  constructor(
    public readonly code:
      | "INVALID_ZIP"
      | "UNSUPPORTED_ARCHIVE"
      | "MACRO_CONTENT"
      | "ARCHIVE_LIMIT",
    message: string,
  ) {
    super(message);
    this.name = "XlsxContainerError";
  }
}

export async function validateXlsxContainer(buffer: Buffer): Promise<void> {
  if (
    buffer.length < 4 ||
    buffer.readUInt32LE(0) !== 0x04034b50
  ) {
    throw new XlsxContainerError(
      "INVALID_ZIP",
      "The file is not a valid .xlsx ZIP container.",
    );
  }

  await new Promise<void>((resolve, reject) => {
    const zipBuffer = Buffer.from(
      buffer,
    ) as unknown as Parameters<typeof yauzl.fromBuffer>[0];
    yauzl.fromBuffer(
      zipBuffer,
      {
        lazyEntries: true,
        autoClose: false,
        decodeStrings: true,
        validateEntrySizes: true,
      },
      (openError, zipFile) => {
        if (openError || !zipFile) {
          reject(
            new XlsxContainerError(
              "INVALID_ZIP",
              "The file is not a readable .xlsx ZIP container.",
            ),
          );
          return;
        }

        const entries = new Set<string>();
        let entryCount = 0;
        let uncompressedBytes = 0;
        let settled = false;
        let contentTypesEntryRef: yauzl.Entry | undefined;
        const finish = (error?: XlsxContainerError) => {
          if (settled) return;
          settled = true;
          zipFile.close();
          if (error) reject(error);
          else resolve();
        };

        zipFile.on("error", () => {
          finish(
            new XlsxContainerError(
              "INVALID_ZIP",
              "The file is not a readable .xlsx ZIP container.",
            ),
          );
        });

        zipFile.on("entry", (entry) => {
          entryCount += 1;
          uncompressedBytes += entry.uncompressedSize;
          const name = entry.fileName.replaceAll("\\", "/");
          const lowerName = name.toLowerCase();
          if (name === "[Content_Types].xml") {
            contentTypesEntryRef = entry;
          }

          if (
            name.startsWith("/") ||
            name.split("/").some((part: string) => part === "..") ||
            (entry.generalPurposeBitFlag & 0x1) !== 0
          ) {
            finish(
              new XlsxContainerError(
                "UNSUPPORTED_ARCHIVE",
                "Encrypted or unsafe archive entries are not supported.",
              ),
            );
            return;
          }

          if (
            lowerName === "xl/vbaproject.bin" ||
            lowerName.startsWith("xl/macrosheets/") ||
            lowerName.startsWith("xl/activex/") ||
            lowerName.startsWith("xl/embeddings/")
          ) {
            finish(
              new XlsxContainerError(
                "MACRO_CONTENT",
                "Macro-enabled or embedded workbook content is not supported.",
              ),
            );
            return;
          }

          if (entryCount > MAX_ARCHIVE_ENTRIES || uncompressedBytes > MAX_UNCOMPRESSED_BYTES) {
            finish(
              new XlsxContainerError(
                "ARCHIVE_LIMIT",
                "The workbook expands beyond the supported archive limits.",
              ),
            );
            return;
          }

          entries.add(name);
          zipFile.readEntry();
        });

        zipFile.on("end", () => {
          const missing = REQUIRED_ZIP_ENTRIES.filter((name) => !entries.has(name));
          if (missing.length > 0) {
            finish(
              new XlsxContainerError(
                "INVALID_ZIP",
                "The file is missing required .xlsx package content.",
              ),
            );
            return;
          }

          // Macro-enabled workbooks advertise their content type even if the
          // uploaded filename was misleading.
          const contentTypes = contentTypesEntryRef;
          if (!contentTypes) {
            finish(
              new XlsxContainerError(
                "INVALID_ZIP",
                "The file is missing the .xlsx content-type manifest.",
              ),
            );
            return;
          }

          zipFile.openReadStream(contentTypes, (streamError, stream) => {
            if (streamError || !stream) {
              finish(
                new XlsxContainerError(
                  "INVALID_ZIP",
                  "The .xlsx content-type manifest could not be read.",
                ),
              );
              return;
            }

            const chunks: Buffer[] = [];
            let readBytes = 0;
            stream.on("data", (chunk: Buffer) => {
              readBytes += chunk.length;
              if (readBytes > MAX_CONTENT_TYPES_BYTES) {
                stream.destroy();
                finish(
                  new XlsxContainerError(
                    "ARCHIVE_LIMIT",
                    "The workbook content-type manifest exceeds its size limit.",
                  ),
                );
                return;
              }
              chunks.push(chunk);
            });
            stream.on("error", () => {
              finish(
                new XlsxContainerError(
                  "INVALID_ZIP",
                  "The .xlsx content-type manifest could not be read.",
                ),
              );
            });
            stream.on("end", () => {
              const xml = Buffer.concat(chunks).toString("utf8").toLowerCase();
              if (
                xml.includes("macroenabled") ||
                xml.includes("vbaproject") ||
                xml.includes("macrosheet")
              ) {
                finish(
                  new XlsxContainerError(
                    "MACRO_CONTENT",
                    "Macro-enabled workbooks are not supported.",
                  ),
                );
                return;
              }
              finish();
            });
          });
        });

        zipFile.readEntry();
      },
    );
  });
}
