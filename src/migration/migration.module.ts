import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { MigrationController } from './controllers/migration.controller';
import { MigrationService } from './services/migration.service';
import { MigrationProcessor } from './workers/migration.processor';
import { SqlParserService } from './services/sql-parser.service';
import { PostgresService } from './services/postgres.service';
import { MysqlToPostgresService } from './services/mysql-to-postgres.service';
import { MIGRATION_QUEUE } from '../constants/queue.constants';

@Module({
    imports: [
        BullModule.forRoot({
            connection: {
                host: process.env.REDIS_HOST || 'redis',
                port: parseInt(process.env.REDIS_PORT || '6379'),
            },
        }),
        BullModule.registerQueue({
            name: MIGRATION_QUEUE,
        }),
    ],
    controllers: [MigrationController],
    providers: [
        MigrationService,
        MigrationProcessor,
        SqlParserService,
        PostgresService,
        MysqlToPostgresService,
    ],
    exports: [MysqlToPostgresService],
})
export class MigrationModule {}
