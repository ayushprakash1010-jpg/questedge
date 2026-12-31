import { Module, Global } from '@nestjs/common';
import { FileCleanupService } from './file-cleanup.service';
import { FileUploadService } from './file-upload.service';

@Global()
@Module({
  providers: [FileUploadService, FileCleanupService],
  exports: [FileUploadService, FileCleanupService],
})
export class FileUploadModule {}
