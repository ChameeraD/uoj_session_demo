import {
  TranscribeClient,
  StartTranscriptionJobCommand,
  GetTranscriptionJobCommand,
  TranscriptionJobStatus,
  MediaFormat,
} from '@aws-sdk/client-transcribe';
import { getObjectAsString } from './s3';

const transcribeClient = new TranscribeClient({});

const EXTENSION_TO_FORMAT: Record<string, MediaFormat> = {
  mp3: MediaFormat.MP3,
  mp4: MediaFormat.MP4,
  wav: MediaFormat.WAV,
  flac: MediaFormat.FLAC,
  ogg: MediaFormat.OGG,
  m4a: MediaFormat.MP4,
};

function getMediaFormat(key: string): MediaFormat {
  const ext = key.split('.').pop()?.toLowerCase() ?? '';
  return EXTENSION_TO_FORMAT[ext] ?? MediaFormat.MP3;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function transcribeAudio(
  bucket: string,
  key: string,
  jobId: string
): Promise<string> {
  const jobName = `feedback-${jobId}-${Date.now()}`;
  const outputKey = `transcriptions/${jobId}/output.json`;

  await transcribeClient.send(
    new StartTranscriptionJobCommand({
      TranscriptionJobName: jobName,
      Media: {
        MediaFileUri: `s3://${bucket}/${key}`,
      },
      OutputBucketName: bucket,
      OutputKey: outputKey,
      MediaFormat: getMediaFormat(key),
      IdentifyLanguage: true,
    })
  );

  // Poll for completion with exponential backoff
  let delay = 5000; // 5 seconds initial
  const maxDelay = 30000; // 30 seconds cap
  const maxAttempts = 60; // ~15 minutes max

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    await sleep(delay);

    const result = await transcribeClient.send(
      new GetTranscriptionJobCommand({
        TranscriptionJobName: jobName,
      })
    );

    const status = result.TranscriptionJob?.TranscriptionJobStatus;

    if (status === TranscriptionJobStatus.COMPLETED) {
      // Read the transcript from S3
      const outputContent = await getObjectAsString(bucket, outputKey);
      const parsed = JSON.parse(outputContent);
      return parsed.results?.transcripts?.[0]?.transcript ?? '';
    }

    if (status === TranscriptionJobStatus.FAILED) {
      const reason =
        result.TranscriptionJob?.FailureReason ?? 'Unknown failure';
      throw new Error(`Transcription failed: ${reason}`);
    }

    // Exponential backoff
    delay = Math.min(delay * 1.5, maxDelay);
  }

  throw new Error('Transcription timed out after maximum polling attempts');
}
