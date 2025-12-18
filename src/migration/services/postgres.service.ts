import { Injectable, OnModuleInit, OnModuleDestroy, Inject } from '@nestjs/common';
import { Pool } from 'pg';
import * as copy from 'pg-copy-streams';
import { MysqlToPostgresService } from './mysql-to-postgres.service';

@Injectable()
export class PostgresService implements OnModuleInit, OnModuleDestroy {
    private pool: Pool;

    constructor(
        @Inject(MysqlToPostgresService)
        private readonly mysqlConverter: MysqlToPostgresService,
    ) {}

    onModuleInit() {
        this.pool = new Pool({
            host: process.env.POSTGRES_HOST || 'postgres',
            port: parseInt(process.env.POSTGRES_PORT || '5432'),
            user: process.env.POSTGRES_USER || 'postgres',
            password: process.env.POSTGRES_PASSWORD || 'postgres',
            database: process.env.POSTGRES_DB || 'migration_db',
            max: 20,
            idleTimeoutMillis: 30000,
            connectionTimeoutMillis: 2000,
        });
    }

    async onModuleDestroy() {
        await this.pool.end();
    }

    async executeQuery(query: string): Promise<any> {
        const client = await this.pool.connect();
        try {
            return await client.query(query);
        } finally {
            client.release();
        }
    }

    async createTable(createTableQuery: string): Promise<void> {
        // Всегда конвертируем - это инструмент для миграции MySQL → PostgreSQL
        console.log(`[PostgresService] Original query:\n${createTableQuery.substring(0, 500)}...`);
        const query = this.mysqlConverter.convertCreateTable(createTableQuery);
        console.log(`[PostgresService] Converted PostgreSQL query:\n${query.substring(0, 500)}...`);
        
        // Extract table name for logging
        const tableMatch = query.match(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?["']?(\w+)["']?/i);
        const tableName = tableMatch ? tableMatch[1] : 'unknown';
        
        console.log(`[PostgresService] Creating table: ${tableName}`);
        console.log(`[PostgresService] Full SQL Query:\n${query}`);
        await this.executeQuery(query);
        console.log(`[PostgresService] Table ${tableName} created successfully`);
    }

    async bulkInsertWithCopy(
        tableName: string,
        columns: string[],
        dataRows: (string | null)[][],
    ): Promise<void> {
        if (dataRows.length === 0) return;

        const client = await this.pool.connect();
        try {
            console.log(`[PostgresService] Starting COPY transaction for table ${tableName}, rows: ${dataRows.length}`);
            // Start transaction
            await client.query('BEGIN');
            console.log(`[PostgresService] Transaction BEGIN for ${tableName}`);
            
            try {
                // Prepare COPY data
                const copyData = dataRows
                    .map((row) => row.map((val) => this.escapeCopyValue(val)).join('\t'))
                    .join('\n');

                const copyQuery = `COPY ${tableName} (${columns.join(', ')}) FROM STDIN WITH (FORMAT text)`;
                console.log(`[PostgresService] COPY query: ${copyQuery}`);
                const stream = client.query(copy.from(copyQuery));

                await new Promise<void>((resolve, reject) => {
                    stream.on('finish', () => {
                        console.log(`[PostgresService] COPY stream finished for ${tableName}`);
                        resolve();
                    });
                    stream.on('error', (err) => {
                        console.error(`[PostgresService] COPY stream error for ${tableName}:`, err);
                        reject(err);
                    });
                    
                    // Write data and end the stream
                    stream.write(copyData);
                    stream.end();
                });

                // Commit transaction
                await client.query('COMMIT');
                console.log(`[PostgresService] Transaction COMMIT for ${tableName} - ${dataRows.length} rows inserted`);
            } catch (error) {
                // Rollback on error
                console.error(`[PostgresService] Error in COPY for ${tableName}, rolling back:`, error.message);
                await client.query('ROLLBACK');
                throw error;
            }
        } finally {
            client.release();
        }
    }

    async bulkInsertWithBatch(
        tableName: string,
        insertStatements: string[],
        batchSize: number = 1000,
    ): Promise<void> {
        if (insertStatements.length === 0) return;

        const client = await this.pool.connect();
        try {
            console.log(`[PostgresService] Starting batch insert transaction for table ${tableName}, statements: ${insertStatements.length}`);
            if (insertStatements.length > 0) {
                console.log(`[PostgresService] First INSERT statement (first 200 chars):\n${insertStatements[0].substring(0, 200)}...`);
            }
            // Выполняем КАЖДЫЙ INSERT отдельно БЕЗ общей транзакции,
            // чтобы ошибка одной строки не ломала остальные.
            // В этом режиме Postgres сам оборачивает каждый запрос в свою транзакцию.
            for (let i = 0; i < insertStatements.length; i += batchSize) {
                const batch = insertStatements.slice(i, i + batchSize);
                for (let j = 0; j < batch.length; j++) {
                    const stmt = batch[j];
                    try {
                        await client.query(stmt);
                    } catch (error: any) {
                        console.error(
                            `[PostgresService] Error executing INSERT for table ${tableName} at index ${i + j}: ${error.message}`,
                        );
                        console.error(
                            `[PostgresService] Failed INSERT (first 300 chars):\n${stmt.substring(0, 300)}...`,
                        );
                        // Не падаем на одной строке — просто пропускаем её
                    }
                }
            }
            
            console.log(
                `[PostgresService] Finished batch insert for ${tableName} - ${insertStatements.length} statements processed (with possible per-row errors)`,
            );
        } finally {
            client.release();
        }
    }

    private escapeCopyValue(value: string | null): string {
        // NULL values - теперь parseValue возвращает null для NULL
        if (value === null || value === undefined) {
            return '\\N';
        }
        // Пустая строка - это валидное значение, не NULL
        if (value === '') {
            return '';
        }
        // Escape special characters for COPY format
        return value
            .replace(/\\/g, '\\\\')
            .replace(/\n/g, '\\n')
            .replace(/\r/g, '\\r')
            .replace(/\t/g, '\\t');
    }

    async extractInsertData(insertStatement: string): Promise<{
        tableName: string;
        columns: string[];
        values: (string | null)[][];
    }> {
        // Parse INSERT INTO table (col1, col2) VALUES (val1, val2), (val3, val4)
        const tableMatch = insertStatement.match(/INSERT\s+INTO\s+["']?(\w+)["']?\s*\(/i);
        if (!tableMatch) {
            throw new Error(`Cannot parse table name from: ${insertStatement.substring(0, 100)}`);
        }

        const tableName = tableMatch[1];
        const columnsMatch = insertStatement.match(/\(([^)]+)\)/);
        if (!columnsMatch) {
            throw new Error(`Cannot parse columns from: ${insertStatement.substring(0, 100)}`);
        }

        const columns = columnsMatch[1]
            .split(',')
            .map((col) => col.trim().replace(/["']/g, ''));

        // Extract VALUES (учитываем многострочные INSERT)
        const valuesMatch = insertStatement.match(/VALUES\s+(.+)/is);
        if (!valuesMatch) {
            throw new Error(`Cannot parse values from: ${insertStatement.substring(0, 100)}`);
        }

        // Убираем завершающую точку с запятой
        let valuesString = valuesMatch[1].trim();
        if (valuesString.endsWith(';')) {
            valuesString = valuesString.slice(0, -1);
        }
        const values: (string | null)[][] = [];
        let currentRow: (string | null)[] = [];
        let currentValue = '';
        let depth = 0;
        let inString = false;
        let stringChar = '';

        for (let i = 0; i < valuesString.length; i++) {
            const char = valuesString[i];

            if ((char === '"' || char === "'") && (i === 0 || valuesString[i - 1] !== '\\')) {
                if (!inString) {
                    inString = true;
                    stringChar = char;
                } else if (char === stringChar) {
                    inString = false;
                    stringChar = '';
                }
                currentValue += char;
            } else if (char === '(' && !inString) {
                if (depth === 0) {
                    currentRow = [];
                    currentValue = '';
                }
                depth++;
                if (depth > 1) currentValue += char;
            } else if (char === ')' && !inString) {
                depth--;
                if (depth === 0) {
                    if (currentValue.trim()) {
                        currentRow.push(this.parseValue(currentValue.trim()));
                    }
                    if (currentRow.length > 0) {
                        values.push(currentRow);
                    }
                    currentRow = [];
                    currentValue = '';
                } else {
                    currentValue += char;
                }
            } else if (char === ',' && depth === 1 && !inString) {
                if (currentValue.trim()) {
                    currentRow.push(this.parseValue(currentValue.trim()));
                }
                currentValue = '';
            } else {
                currentValue += char;
            }
        }

        return { tableName, columns, values };
    }

    private parseValue(value: string): string | null {
        value = value.trim();
        if (value === 'NULL' || value === 'null') {
            return null;  // Реальный NULL, не пустая строка
        }
        // Remove quotes
        if ((value.startsWith("'") && value.endsWith("'")) ||
            (value.startsWith('"') && value.endsWith('"'))) {
            return value.slice(1, -1).replace(/''/g, "'").replace(/\\'/g, "'");
        }
        return value;
    }
}
