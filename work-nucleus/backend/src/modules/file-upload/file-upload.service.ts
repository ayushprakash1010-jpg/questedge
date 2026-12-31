import {
  Injectable,
  OnModuleInit,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  ListObjectsV2Command,
  CreateBucketCommand,
  HeadBucketCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { randomUUID } from 'crypto';

/** What each accepted type is saved as. The uploader's own file name is never kept. */
const RESUME_EXTENSIONS: Record<string, string> = {
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
    'docx',
  'application/msword': 'doc',
};
const ONBOARDING_EXTENSIONS: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/png': 'png',
  'image/jpeg': 'jpg',
};

/** Offers, identity papers and background-check files. */
export const PRIVATE_DOCUMENT_URL_SECONDS = 5 * 60;
const RESUME_URL_SECONDS = 60 * 60;

/** Which files a person's own folders hold, for clearing every version at once. */
const PERSONAL_FOLDER = /^(?:resumes|joining)\/[\w-]{16,}\/$|^offers\/[\w-]{16,}\/[\w-]{16,}\/$/;

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB

/**
 * Validates file magic bytes to verify content matches declared MIME type (P0-12 / F-14).
 * Rejects executables, scripts, or corrupt files masquerading as documents.
 */
function validateMagicBytes(buffer: Buffer, mimetype: string): boolean {
  if (!buffer || buffer.length < 4) return false;

  // PDF: %PDF- (0x25 0x50 0x44 0x46)
  if (
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46
  ) {
    return mimetype === 'application/pdf';
  }

  // DOCX: ZIP archive header PK\x03\x04 (0x50 0x4B 0x03 0x04)
  if (
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    buffer[2] === 0x03 &&
    buffer[3] === 0x04
  ) {
    return (
      mimetype ===
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );
  }

  // DOC (legacy Microsoft Compound File Binary Format / OLE2): 0xD0 0xCF 0x11 0xE0
  if (
    buffer[0] === 0xd0 &&
    buffer[1] === 0xcf &&
    buffer[2] === 0x11 &&
    buffer[3] === 0xe0
  ) {
    return mimetype === 'application/msword';
  }

  return false;
}

@Injectable()
export class FileUploadService implements OnModuleInit {
  private readonly s3: S3Client;
  private readonly bucket: string;
  private readonly logger = new Logger(FileUploadService.name);

  constructor(private readonly config: ConfigService) {
    this.bucket =
      this.config.get<string>('S3_BUCKET') ||
      this.config.get<string>('AWS_BUCKET_NAME') ||
      'questedge-resumes';

    const accessKeyId =
      this.config.get<string>('S3_ACCESS_KEY') ||
      this.config.get<string>('S3_ACCESS_KEY_ID') ||
      this.config.get<string>('AWS_ACCESS_KEY_ID') ||
      'minioadmin';

    const secretAccessKey =
      this.config.get<string>('S3_SECRET_KEY') ||
      this.config.get<string>('S3_SECRET_ACCESS_KEY') ||
      this.config.get<string>('AWS_SECRET_ACCESS_KEY') ||
      'minioadmin';

    const region =
      this.config.get<string>('S3_REGION') ||
      this.config.get<string>('AWS_REGION') ||
      'us-east-1';

    const customEndpoint = this.config.get<string>('S3_ENDPOINT');
    const isAwsConfig = Boolean(
      this.config.get<string>('AWS_REGION') ||
      this.config.get<string>('AWS_ACCESS_KEY_ID'),
    );

    const s3Config: any = {
      region,
      credentials: {
        accessKeyId,
        secretAccessKey,
      },
    };

    if (customEndpoint) {
      s3Config.endpoint = customEndpoint;
      s3Config.forcePathStyle = true;
    } else if (!isAwsConfig) {
      // Local Minio fallback
      s3Config.endpoint = 'http://localhost:9000';
      s3Config.forcePathStyle = true;
    }

    this.s3 = new S3Client(s3Config);
  }

  async onModuleInit() {
    try {
      await this.s3.send(new HeadBucketCommand({ Bucket: this.bucket }));
      this.logger.log(`Bucket "${this.bucket}" exists`);
    } catch {
      this.logger.log(`Creating bucket "${this.bucket}"...`);
      try {
        await this.s3.send(new CreateBucketCommand({ Bucket: this.bucket }));
        this.logger.log(`Bucket "${this.bucket}" created`);
      } catch (err: any) {
        this.logger.warn(
          `Failed to create bucket "${this.bucket}": ${err.message}. File uploads will fail until configured.`,
        );
      }
    }
  }

  async uploadResume(
    file: Express.Multer.File,
    candidateId: string,
  ): Promise<string> {
    if (!file || !file.buffer) {
      throw new BadRequestException('No file content provided.');
    }

    const extension = RESUME_EXTENSIONS[file.mimetype];
    if (!extension) {
      throw new BadRequestException(
        'Invalid file type. Only PDF, DOCX, and DOC files are allowed.',
      );
    }

    if (file.size > MAX_FILE_SIZE || file.buffer.length > MAX_FILE_SIZE) {
      throw new BadRequestException('File size must not exceed 10 MB.');
    }

    // P0-12: Magic byte validation to prevent MIME spoofing
    if (!validateMagicBytes(file.buffer, file.mimetype)) {
      throw new BadRequestException(
        'File contents do not match the expected document format.',
      );
    }

    // Sanitize candidate ID to prevent path traversal in S3 keys
    const safeCandidateId = candidateId.replace(/[^a-zA-Z0-9_-]/g, '');
    const key = `resumes/${safeCandidateId}/${randomUUID()}.${extension}`;

    await this.s3.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: file.buffer,
        ContentType: file.mimetype,
      }),
    );

    return key;
  }

  async uploadOnboardingDoc(
    file: Express.Multer.File,
    joiningId: string,
  ): Promise<string> {
    if (!file || !file.buffer) {
      throw new BadRequestException('No file content provided.');
    }
    const extension = ONBOARDING_EXTENSIONS[file.mimetype];
    if (!extension) {
      throw new BadRequestException(
        'Invalid file type. Only PDF, PNG, and JPEG files are allowed.',
      );
    }
    if (file.size > MAX_FILE_SIZE || file.buffer.length > MAX_FILE_SIZE) {
      throw new BadRequestException('File size must not exceed 10 MB.');
    }

    const buf = file.buffer;
    const isPdf =
      buf.length >= 4 &&
      buf[0] === 0x25 &&
      buf[1] === 0x50 &&
      buf[2] === 0x44 &&
      buf[3] === 0x46;
    const isPng =
      buf.length >= 4 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47;
    const isJpeg =
      buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;

    const valid =
      (file.mimetype === 'application/pdf' && isPdf) ||
      (file.mimetype === 'image/png' && isPng) ||
      (file.mimetype === 'image/jpeg' && isJpeg);

    if (!valid) {
      throw new BadRequestException(
        'File contents do not match the expected document format.',
      );
    }

    const safeJoiningId = joiningId.replace(/[^a-zA-Z0-9_-]/g, '');
    const key = `joining/${safeJoiningId}/${randomUUID()}.${extension}`;

    await this.s3.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: file.buffer,
        ContentType: file.mimetype,
      }),
    );

    return key;
  }

  async getPresignedUrl(
    key: string,
    filename?: string,
    expiresIn = RESUME_URL_SECONDS,
  ): Promise<string> {
    const cleanFilename = filename
      ? filename.trim().replace(/[^a-zA-Z0-9._-]/g, '_')
      : undefined;

    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: key,
      ...(cleanFilename
        ? { ResponseContentDisposition: `inline; filename="${cleanFilename}"` }
        : {}),
    });
    return getSignedUrl(this.s3, command, { expiresIn });
  }

  async getFileBuffer(key: string): Promise<Buffer> {
    const response = await this.s3.send(
      new GetObjectCommand({ Bucket: this.bucket, Key: key }),
    );
    const stream = response.Body as NodeJS.ReadableStream;
    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
      chunks.push(Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
  }

  async deleteFile(key: string): Promise<void> {
    if (!key || !this.s3 || !this.bucket) return;
    try {
      await this.removeFile(key);
    } catch (err) {
      this.logger.warn(`Failed to delete S3 object ${key}: ${err}`);
    }
  }

  /** Like `deleteFile`, but throws when storage refuses, so a job can try again. */
  async removeFile(key: string): Promise<void> {
    await this.s3.send(
      new DeleteObjectCommand({ Bucket: this.bucketOf(key), Key: key }),
    );
  }

  /** Removes everything in one person's folder except the files in `keep`. */
  async removeFolder(folder: string, keep: string[] = []): Promise<void> {
    // An empty or partial id would match other people's files
    if (!PERSONAL_FOLDER.test(folder)) {
      throw new Error('Refusing to clear a folder that is not one person\'s');
    }
    let page: string | undefined;
    do {
      const listed = await this.s3.send(
        new ListObjectsV2Command({
          Bucket: this.bucketOf(folder),
          Prefix: folder,
          ContinuationToken: page,
        }),
      );
      for (const { Key: key } of listed.Contents ?? []) {
        if (key && !keep.includes(key)) await this.removeFile(key);
      }
      page = listed.IsTruncated ? listed.NextContinuationToken : undefined;
    } while (page);
  }

  /** Offer letters can be kept in a bucket of their own. */
  private bucketOf(key: string): string {
    return key.startsWith('offers/')
      ? this.config.get<string>('S3_OFFERS_BUCKET') || this.bucket
      : this.bucket;
  }
}
