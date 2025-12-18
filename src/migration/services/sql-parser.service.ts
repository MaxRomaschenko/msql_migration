import { Injectable } from '@nestjs/common';
import { createReadStream } from 'fs';
import { Readable } from 'stream';

export interface ParsedSQL {
    createTables: string[];
    inserts: Map<string, string[]>; // tableName -> insert statements
}

@Injectable()
export class SqlParserService {
    async parseSqlFile(filePath: string): Promise<ParsedSQL> {
        const createTables: string[] = [];
        const inserts: Map<string, string[]> = new Map();
        
        let currentStatement = '';
        let inString = false;
        let stringChar = '';
        let inComment = false;
        let commentType = ''; // '--' or '/*'

        return new Promise((resolve, reject) => {
            const stream = createReadStream(filePath, { encoding: 'utf8', highWaterMark: 64 * 1024 });
            
            stream.on('data', (chunk: string) => {
                for (let i = 0; i < chunk.length; i++) {
                    const char = chunk[i];
                    const nextChar = chunk[i + 1];
                    
                    // Handle comments
                    if (!inString && !inComment) {
                        if (char === '-' && nextChar === '-') {
                            inComment = true;
                            commentType = '--';
                            i++; // skip next char
                            continue;
                        }
                        if (char === '/' && nextChar === '*') {
                            inComment = true;
                            commentType = '/*';
                            i++; // skip next char
                            continue;
                        }
                    }
                    
                    if (inComment) {
                        if (commentType === '--' && char === '\n') {
                            inComment = false;
                            commentType = '';
                        } else if (commentType === '/*' && char === '*' && nextChar === '/') {
                            inComment = false;
                            commentType = '';
                            i++; // skip next char
                        }
                        continue;
                    }
                    
                    // Handle strings
                    if ((char === '"' || char === "'") && !inString) {
                        inString = true;
                        stringChar = char;
                        currentStatement += char;
                    } else if (char === stringChar && inString) {
                        // Check if it's escaped
                        if (chunk[i - 1] === '\\') {
                            currentStatement += char;
                        } else {
                            inString = false;
                            stringChar = '';
                            currentStatement += char;
                        }
                    } else {
                        currentStatement += char;
                    }
                    
                    // Check for statement end (semicolon outside of string)
                    if (char === ';' && !inString && !inComment) {
                        const trimmed = currentStatement.trim();
                        if (trimmed) {
                            this.processStatement(trimmed, createTables, inserts);
                        }
                        currentStatement = '';
                    }
                }
            });
            
            stream.on('end', () => {
                // Process remaining statement
                const trimmed = currentStatement.trim();
                if (trimmed) {
                    this.processStatement(trimmed, createTables, inserts);
                }
                resolve({ createTables, inserts });
            });
            
            stream.on('error', reject);
        });
    }

    private processStatement(
        statement: string,
        createTables: string[],
        inserts: Map<string, string[]>,
    ) {
        const upper = statement.toUpperCase().trim();
        
        if (upper.startsWith('CREATE TABLE')) {
            createTables.push(statement);
        } else if (/^INSERT\s+INTO\b/i.test(upper)) {
            // Extract table name (поддерживаем обратные кавычки, двойные кавычки и без кавычек)
            // Также поддерживаем множественные пробелы между INSERT и INTO
            const match = statement.match(/INSERT\s+INTO\s+[`"']?(\w+)[`"']?/i);
            if (match) {
                const tableName = match[1];
                if (!inserts.has(tableName)) {
                    inserts.set(tableName, []);
                }
                inserts.get(tableName)!.push(statement);
            }
        }
    }
}
