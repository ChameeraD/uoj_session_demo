import {
  TextractClient,
  DetectDocumentTextCommand,
  Block,
} from '@aws-sdk/client-textract';

const textractClient = new TextractClient({});

export async function extractTextFromDocument(
  bucket: string,
  key: string
): Promise<string> {
  const response = await textractClient.send(
    new DetectDocumentTextCommand({
      Document: {
        S3Object: {
          Bucket: bucket,
          Name: key,
        },
      },
    })
  );

  if (!response.Blocks) {
    return '';
  }

  const lines = response.Blocks.filter(
    (block: Block) => block.BlockType === 'LINE' && block.Text
  ).map((block: Block) => block.Text!);

  return lines.join('\n');
}
