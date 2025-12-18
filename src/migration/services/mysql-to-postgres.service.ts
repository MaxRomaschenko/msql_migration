import { Injectable } from '@nestjs/common';

@Injectable()
export class MysqlToPostgresService {
    /**
     * Конвертирует MySQL CREATE TABLE синтаксис в PostgreSQL
     */
    convertCreateTable(mysqlQuery: string): string {
        let query = mysqlQuery;

        // Убираем обратные кавычки и заменяем на двойные или убираем
        query = query.replace(/`([^`]+)`/g, (match, name) => {
            // Если имя содержит специальные символы или зарезервированные слова, используем двойные кавычки
            if (/[^a-zA-Z0-9_]/.test(name) || this.isReservedWord(name)) {
                return `"${name}"`;
            }
            return name;
        });

        // Конвертируем типы данных MySQL в PostgreSQL
        query = this.convertDataTypes(query);

        // Убираем MySQL специфичные опции
        query = this.removeMysqlOptions(query);

        // Конвертируем AUTO_INCREMENT
        query = this.convertAutoIncrement(query);

        // Исправляем возможные проблемы с NOT NULL
        // Убеждаемся, что NOT NULL правильно разделены пробелами
        query = query.replace(/\bNOT\s+NULL\b/gi, 'NOT NULL');
        query = query.replace(/\bNULL\b/gi, 'NULL');

        // Фиксим возможные артефакты после конвертации типов
        // Например, из-за замены int(11) → INTEGER мог появиться шаблон
        //   "id INTEGER) NOT NULL" (лишняя закрывающая скобка перед NOT NULL)
        query = query.replace(/(\b\w+\s+\w+)\)\s+NOT\s+NULL/gi, '$1 NOT NULL');

        // Нормализуем пробелы (заменяем множественные пробелы/переносы на один пробел, но сохраняем структуру)
        // Сохраняем пробелы вокруг скобок и запятых
        query = query
            .replace(/\s+/g, ' ') // Заменяем множественные пробелы/переносы на один пробел
            .replace(/\s*\(\s*/g, ' (') // Нормализуем пробелы перед открывающей скобкой
            .replace(/\s*\)\s*/g, ') ') // Нормализуем пробелы после закрывающей скобки
            .replace(/\s*,\s*/g, ', ') // Нормализуем пробелы вокруг запятых
            .replace(/\s*;\s*/g, ';') // Убираем пробелы вокруг точки с запятой
            .trim();

        return query;
    }

    /**
     * Конвертирует типы данных MySQL в PostgreSQL
     */
    private convertDataTypes(query: string): string {
        // tinyint(N) или tinyint -> SMALLINT
        query = query.replace(/\btinyint\s*\(\s*\d+\s*\)/gi, 'SMALLINT');
        query = query.replace(/\btinyint\b/gi, 'SMALLINT');

        // smallint(N) или smallint -> SMALLINT
        query = query.replace(/\bsmallint\s*\(\s*\d+\s*\)/gi, 'SMALLINT');
        query = query.replace(/\bsmallint\b/gi, 'SMALLINT');

        // mediumint(N) или mediumint -> INTEGER
        query = query.replace(/\bmediumint\s*\(\s*\d+\s*\)/gi, 'INTEGER');
        query = query.replace(/\bmediumint\b/gi, 'INTEGER');

        // bigint(N) или bigint -> BIGINT
        query = query.replace(/\bbigint\s*\(\s*\d+\s*\)/gi, 'BIGINT');
        query = query.replace(/\bbigint\b/gi, 'BIGINT');

        // int(N) или int -> INTEGER (после других типов чтобы не захватить tinyint и т.д.)
        query = query.replace(/\bint\s*\(\s*\d+\s*\)/gi, 'INTEGER');
        query = query.replace(/\bint\b/gi, 'INTEGER');

        // longtext -> TEXT
        query = query.replace(/\blongtext\b/gi, 'TEXT');

        // mediumtext -> TEXT
        query = query.replace(/\bmediumtext\b/gi, 'TEXT');

        // tinytext -> TEXT
        query = query.replace(/\btinytext\b/gi, 'TEXT');

        // datetime -> TIMESTAMP
        query = query.replace(/\bdatetime\b/gi, 'TIMESTAMP');

        // timestamp -> TIMESTAMP
        query = query.replace(/\btimestamp\b/gi, 'TIMESTAMP');

        // date -> DATE
        query = query.replace(/\bdate\b/gi, 'DATE');

        // time -> TIME
        query = query.replace(/\btime\b/gi, 'TIME');

        // float -> REAL
        query = query.replace(/\bfloat\b/gi, 'REAL');

        // double -> DOUBLE PRECISION
        query = query.replace(/\bdouble\b/gi, 'DOUBLE PRECISION');

        // blob -> BYTEA
        query = query.replace(/\bblob\b/gi, 'BYTEA');

        // longblob -> BYTEA
        query = query.replace(/\blongblob\b/gi, 'BYTEA');

        // enum -> VARCHAR (упрощенная конвертация)
        query = query.replace(/\benum\s*\([^)]+\)/gi, 'VARCHAR(255)');

        // set -> VARCHAR
        query = query.replace(/\bset\s*\([^)]+\)/gi, 'VARCHAR(255)');

        // mediumblob -> BYTEA
        query = query.replace(/\bmediumblob\b/gi, 'BYTEA');

        // tinyblob -> BYTEA  
        query = query.replace(/\btinyblob\b/gi, 'BYTEA');

        return query;
    }

    /**
     * Убирает MySQL специфичные опции
     */
    private removeMysqlOptions(query: string): string {
        // Убираем ENGINE=MyISAM, ENGINE=InnoDB и т.д.
        query = query.replace(/\s+ENGINE\s*=\s*\w+/gi, '');

        // Убираем DEFAULT CHARSET
        query = query.replace(/\s+DEFAULT\s+CHARSET\s*=\s*\w+/gi, '');

        // Убираем COLLATE
        query = query.replace(/\s+COLLATE\s*=\s*\w+/gi, '');

        // Убираем COMMENT
        query = query.replace(/\s+COMMENT\s*=\s*['"][^'"]*['"]/gi, '');

        // Убираем AUTO_INCREMENT=число (оставляем только AUTO_INCREMENT в определении колонки)
        query = query.replace(/\s+AUTO_INCREMENT\s*=\s*\d+/gi, '');

        return query;
    }

    /**
     * Конвертирует AUTO_INCREMENT в PostgreSQL SERIAL или IDENTITY
     */
    private convertAutoIncrement(query: string): string {
        // Ищем колонки с AUTO_INCREMENT
        // Заменяем INTEGER AUTO_INCREMENT на SERIAL
        query = query.replace(/\bINTEGER\s+AUTO_INCREMENT/gi, 'SERIAL');

        // Если есть PRIMARY KEY с AUTO_INCREMENT, используем SERIAL PRIMARY KEY
        query = query.replace(/\bSERIAL\s+NOT\s+NULL\s+PRIMARY\s+KEY/gi, 'SERIAL PRIMARY KEY');
        query = query.replace(/\bSERIAL\s+PRIMARY\s+KEY/gi, 'SERIAL PRIMARY KEY');

        // Убираем AUTO_INCREMENT если он остался отдельно
        query = query.replace(/\s+AUTO_INCREMENT/gi, '');

        return query;
    }

    /**
     * Проверяет, является ли слово зарезервированным в PostgreSQL
     */
    private isReservedWord(word: string): boolean {
        const reservedWords = [
            'user', 'order', 'group', 'table', 'index', 'view', 'select', 'insert',
            'update', 'delete', 'create', 'drop', 'alter', 'grant', 'revoke',
            'all', 'and', 'any', 'as', 'asc', 'authorization', 'between', 'by',
            'case', 'cast', 'check', 'column', 'constraint', 'current_date',
            'current_time', 'current_timestamp', 'current_user', 'default',
            'distinct', 'else', 'end', 'except', 'exists', 'false', 'for',
            'foreign', 'from', 'full', 'having', 'in', 'inner', 'intersect',
            'into', 'is', 'join', 'left', 'like', 'limit', 'natural', 'not',
            'null', 'offset', 'on', 'or', 'outer', 'over', 'overlaps', 'primary',
            'references', 'right', 'select', 'session_user', 'some', 'table',
            'then', 'to', 'true', 'union', 'unique', 'unknown', 'using', 'when',
            'where', 'with',
        ];
        return reservedWords.includes(word.toLowerCase());
    }

    /**
     * Конвертирует INSERT statements (может понадобиться для обработки значений)
     */
    convertInsert(insertQuery: string): string {
        let query = insertQuery;

        // Убираем обратные кавычки в именах таблиц и колонок
        query = query.replace(/`([^`]+)`/g, (match, name) => {
            if (/[^a-zA-Z0-9_]/.test(name) || this.isReservedWord(name)) {
                return `"${name}"`;
            }
            return name;
        });

        return query;
    }
}
