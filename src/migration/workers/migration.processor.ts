import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { Injectable, Inject } from '@nestjs/common';
import { MIGRATION_JOB, MIGRATION_QUEUE } from '../../constants/queue.constants';
import { SqlParserService } from '../services/sql-parser.service';
import { PostgresService } from '../services/postgres.service';
import { MysqlToPostgresService } from '../services/mysql-to-postgres.service';
import { Redis } from 'ioredis';
import { unlink } from 'fs/promises';

@Processor(MIGRATION_QUEUE)
@Injectable()
export class MigrationProcessor extends WorkerHost {
    private redis: Redis;

    constructor(
        private readonly sqlParser: SqlParserService,
        private readonly postgres: PostgresService,
        @Inject(MysqlToPostgresService)
        private readonly mysqlConverter: MysqlToPostgresService,
    ) {
        super();
        this.redis = new Redis({
            host: process.env.REDIS_HOST || 'redis',
            port: parseInt(process.env.REDIS_PORT || '6379'),
        });
    }

    async process(job: Job) {
        if (job.name !== MIGRATION_JOB) return;

        const { filePath } = job.data;
        const jobIdStr = job.id as string;

        try {
            job.log(`Start migration. File: ${filePath}`);
            await job.updateProgress(5);
            await this.notifyProgress(jobIdStr, 5, 'Начало парсинга SQL файла');

            // Parse SQL file
            const parsed = await this.sqlParser.parseSqlFile(filePath);
            job.log(`Parsed: ${parsed.createTables.length} CREATE TABLE statements, ${parsed.inserts.size} tables with inserts`);
            await job.updateProgress(15);
            await this.notifyProgress(jobIdStr, 15, `Найдено ${parsed.createTables.length} таблиц для создания`);

            // Create tables with retry logic for FK dependencies
            let tableIndex = 0;
            let pendingTables = [...parsed.createTables];
            let retryTables: string[] = [];
            let maxRetries = 3;
            let retryCount = 0;

            while (pendingTables.length > 0 && retryCount < maxRetries) {
                retryTables = [];
                
                for (const createTable of pendingTables) {
                    try {
                        console.log(`[MigrationProcessor] Creating table ${tableIndex + 1}/${parsed.createTables.length} (attempt ${retryCount + 1})`);
                        await this.postgres.createTable(createTable);
                        tableIndex++;
                        const progress = 15 + Math.floor((tableIndex / parsed.createTables.length) * 20);
                        await job.updateProgress(progress);
                        await this.notifyProgress(
                            jobIdStr,
                            progress,
                            `Создана таблица ${tableIndex}/${parsed.createTables.length}`,
                        );
                        console.log(`[MigrationProcessor] Table ${tableIndex} created successfully`);
                    } catch (error) {
                        console.error(`[MigrationProcessor] Error creating table:`, error);
                        job.log(`Error creating table: ${error.message}`);
                        // If FK constraint error, retry later
                        if (error.message && (
                            error.message.includes('does not exist') ||
                            error.message.includes('foreign key') ||
                            error.message.includes('FOREIGN KEY')
                        )) {
                            console.log(`[MigrationProcessor] Will retry table due to FK dependency`);
                            retryTables.push(createTable);
                        }
                    }
                }
                
                pendingTables = retryTables;
                retryCount++;
                
                if (pendingTables.length > 0) {
                    console.log(`[MigrationProcessor] ${pendingTables.length} tables pending for retry (attempt ${retryCount + 1})`);
                }
            }

            if (pendingTables.length > 0) {
                job.log(`Warning: ${pendingTables.length} tables could not be created after ${maxRetries} retries`);
            }

            await job.updateProgress(35);
            await this.notifyProgress(jobIdStr, 35, 'Начало вставки данных');

            // Отключаем FK проверки на время вставки данных
            try {
                await this.postgres.executeQuery('SET session_replication_role = replica;');
                console.log('[MigrationProcessor] FK checks disabled');
            } catch (e) {
                console.log('[MigrationProcessor] Could not disable FK checks, continuing anyway');
            }

            // Process inserts with COPY for better performance
            let processedTables = 0;
            const totalTables = parsed.inserts.size;

            for (const [tableName, insertStatements] of parsed.inserts.entries()) {
                // Проверяем, является ли это MySQL синтаксисом (проверяем первый INSERT)
                const isMysqlInsert = insertStatements.length > 0 && insertStatements[0].includes('`');
                
                try {
                    job.log(`Processing ${insertStatements.length} inserts for table ${tableName}`);

                    // Конвертируем первый INSERT если это MySQL синтаксис
                    let firstInsert = insertStatements[0];
                    if (isMysqlInsert) {
                        firstInsert = this.mysqlConverter.convertInsert(firstInsert);
                    }

                    // Extract data from first insert to get structure
                    const { columns, values: firstValues } = await this.postgres.extractInsertData(firstInsert);

                    // Collect all values
                    const allValues: (string | null)[][] = [...firstValues];

                    // Process remaining inserts in batches
                    const batchSize = 1000;
                    for (let i = 1; i < insertStatements.length; i += batchSize) {
                        const batch = insertStatements.slice(i, i + batchSize);
                        for (const insert of batch) {
                            try {
                                // Конвертируем INSERT если это MySQL синтаксис
                                let convertedInsert = insert;
                                if (isMysqlInsert) {
                                    convertedInsert = this.mysqlConverter.convertInsert(insert);
                                }
                                const { values } = await this.postgres.extractInsertData(convertedInsert);
                                allValues.push(...values);
                            } catch (error) {
                                job.log(`Error parsing insert statement: ${error.message}`);
                            }
                        }

                        // Insert batch using COPY
                        if (allValues.length >= batchSize || i + batchSize >= insertStatements.length) {
                            const batchToInsert = allValues.splice(0, batchSize);
                            if (batchToInsert.length > 0) {
                                await this.postgres.bulkInsertWithCopy(tableName, columns, batchToInsert);
                            }
                        }
                    }

                    // Insert remaining values
                    if (allValues.length > 0) {
                        console.log(`[MigrationProcessor] Inserting remaining ${allValues.length} rows into ${tableName}`);
                        await this.postgres.bulkInsertWithCopy(tableName, columns, allValues);
                    }

                    processedTables++;
                    console.log(`[MigrationProcessor] Successfully processed table ${tableName} (${processedTables}/${totalTables})`);
                    const progress = 35 + Math.floor((processedTables / totalTables) * 60);
                    await job.updateProgress(progress);
                    await this.notifyProgress(
                        jobIdStr,
                        progress,
                        `Обработано таблиц: ${processedTables}/${totalTables}`,
                    );
                } catch (error) {
                    job.log(`Error processing table ${tableName}: ${error.message}`);
                    // Try fallback to batch inserts
                    try {
                        // Конвертируем все INSERT statements если это MySQL
                        let convertedInserts = insertStatements;
                        if (isMysqlInsert) {
                            convertedInserts = insertStatements.map(insert => 
                                this.mysqlConverter.convertInsert(insert)
                            );
                        }
                        await this.postgres.bulkInsertWithBatch(tableName, convertedInserts, 500);
                        processedTables++;
                        const progress = 35 + Math.floor((processedTables / totalTables) * 60);
                        await job.updateProgress(progress);
                        await this.notifyProgress(
                            jobIdStr,
                            progress,
                            `Обработано таблиц: ${processedTables}/${totalTables}`,
                        );
                    } catch (fallbackError) {
                        job.log(`Fallback also failed for ${tableName}: ${fallbackError.message}`);
                    }
                }
            }

            // Включаем FK проверки обратно
            try {
                await this.postgres.executeQuery('SET session_replication_role = DEFAULT;');
                console.log('[MigrationProcessor] FK checks re-enabled');
            } catch (e) {
                console.log('[MigrationProcessor] Could not re-enable FK checks');
            }

            await job.updateProgress(100);
            job.log('Migration finished successfully');
            console.log('[MigrationProcessor] Migration finished successfully');

            // Clean up uploaded file
            try {
                await unlink(filePath);
            } catch (error) {
                job.log(`Warning: Could not delete file ${filePath}: ${error.message}`);
            }

            const result = {
                status: 'completed',
                tablesCreated: parsed.createTables.length,
                tablesFilled: processedTables,
                totalInserts: Array.from(parsed.inserts.values()).reduce((sum, arr) => sum + arr.length, 0),
            };

            await this.notifyComplete(jobIdStr, result);
            return result;
        } catch (error) {
            job.log(`Migration failed: ${error.message}`);
            await job.updateProgress(0);
            await this.notifyError(jobIdStr, error.message);
            throw error;
        }
    }

    private async notifyProgress(jobId: string, progress: number, message?: string) {
        await this.redis.publish(
            'migration:progress',
            JSON.stringify({
                jobId,
                progress,
                message,
                timestamp: new Date().toISOString(),
            }),
        );
    }

    private async notifyComplete(jobId: string, result: any) {
        await this.redis.publish(
            'migration:complete',
            JSON.stringify({
                jobId,
                status: 'completed',
                result,
                timestamp: new Date().toISOString(),
            }),
        );
    }

    private async notifyError(jobId: string, error: string) {
        await this.redis.publish(
            'migration:error',
            JSON.stringify({
                jobId,
                status: 'failed',
                error,
                timestamp: new Date().toISOString(),
            }),
        );
    }
}
