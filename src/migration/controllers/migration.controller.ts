import {
    Controller,
    Post,
    UploadedFile,
    UseInterceptors,
    Get,
    Param,
    BadRequestException, Res,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { randomUUID } from 'crypto';
import { extname, join } from 'path';
import { existsSync, mkdirSync } from 'fs';
import { MigrationService } from '../services/migration.service';

@Controller('migration')
export class MigrationController {
    constructor(private readonly service: MigrationService) {
        // Ensure uploads directory exists
        const uploadsDir = './uploads';
        if (!existsSync(uploadsDir)) {
            mkdirSync(uploadsDir, { recursive: true });
        }
    }

    @Post('upload')
    @UseInterceptors(
        FileInterceptor('file', {
            storage: diskStorage({
                destination: './uploads',
                filename: (_, file, cb) => cb(null, `${randomUUID()}${extname(file.originalname)}`),
            }),
            limits: { fileSize: 1024 * 1024 * 1024 }, // 1GB
            fileFilter: (_, file, cb) => {
                const ext = extname(file.originalname).toLowerCase();
                if (ext === '.sql' || ext === '.msql') {
                    cb(null, true);
                } else {
                    cb(new BadRequestException('Only .sql and .msql files are allowed'), false);
                }
            },
        }),
    )
    async upload(@UploadedFile() file: Express.Multer.File ) {
        if (!file) {
            throw new BadRequestException('File is required');
        }
        return this.service.enqueueMigration(file.path);
    }

    // @Get('status/:jobId')
    // getStatus(@Param('jobId') jobId: string) {
    //     return this.service.getStatus(jobId);
    // }
}
