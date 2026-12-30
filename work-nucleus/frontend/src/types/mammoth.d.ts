declare module "mammoth/mammoth.browser.js" {
  type Input = { arrayBuffer: ArrayBuffer };
  type Result = Promise<{ value: string; messages: any[] }>;
  type ImageConverter = { __mammothBrand: "ImageConverter" };

  export function extractRawText(input: Input): Result;
  export function convertToHtml(input: Input, options?: { convertImage?: ImageConverter }): Result;
  export const images: {
    imgElement(toAttributes: () => Promise<{ src: string }>): ImageConverter;
  };
}
