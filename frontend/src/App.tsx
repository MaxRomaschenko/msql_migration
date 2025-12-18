import { useState, useEffect } from 'react';
import { io, Socket } from 'socket.io-client';
import FileUpload from './components/FileUpload';
import MigrationProgress from './components/MigrationProgress';
import './App.css';

interface MigrationStatus {
  jobId: string | null;
  progress: number;
  message: string;
  status: 'idle' | 'uploading' | 'processing' | 'completed' | 'error';
  result: any;
  error: string | null;
}

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3001';

function App() {
  const [, setSocket] = useState<Socket | null>(null);
  const [migration, setMigration] = useState<MigrationStatus>({
    jobId: null,
    progress: 0,
    message: '',
    status: 'idle',
    result: null,
    error: null,
  });

  useEffect(() => {
    // Подключаемся к WebSocket
    const newSocket = io(API_URL, {
      transports: ['websocket', 'polling'],
    });

    newSocket.on('connect', () => {
      console.log('Connected to WebSocket');
    });

    newSocket.on('disconnect', () => {
      console.log('Disconnected from WebSocket');
    });

    // Слушаем прогресс миграции
    newSocket.on('migration:progress', (data) => {
      if (data.jobId === migration.jobId) {
        setMigration((prev) => ({
          ...prev,
          progress: data.progress,
          message: data.message || prev.message,
          status: 'processing',
        }));
      }
    });

    // Слушаем завершение миграции
    newSocket.on('migration:complete', (data) => {
      if (data.jobId === migration.jobId) {
        setMigration((prev) => ({
          ...prev,
          progress: 100,
          status: 'completed',
          result: data.result,
          message: 'Миграция успешно завершена!',
        }));
      }
    });

    // Слушаем ошибки
    newSocket.on('migration:error', (data) => {
      if (data.jobId === migration.jobId) {
        setMigration((prev) => ({
          ...prev,
          status: 'error',
          error: data.error,
          message: `Ошибка: ${data.error}`,
        }));
      }
    });

    setSocket(newSocket);

    return () => {
      newSocket.close();
    };
  }, [migration.jobId]);

  const handleFileUpload = async (file: File) => {
    setMigration({
      jobId: null,
      progress: 0,
      message: 'Загрузка файла...',
      status: 'uploading',
      result: null,
      error: null,
    });

    try {
      const formData = new FormData();
      formData.append('file', file);

      const response = await fetch(`${API_URL}/migration/upload`, {
        method: 'POST',
        body: formData,
      });

      if (!response.ok) {
        throw new Error(`Ошибка загрузки: ${response.statusText}`);
      }

      const data = await response.json();
      setMigration((prev) => ({
        ...prev,
        jobId: data.jobId,
        status: 'processing',
        message: 'Файл загружен, начинается обработка...',
      }));
    } catch (error: any) {
      setMigration((prev) => ({
        ...prev,
        status: 'error',
        error: error.message,
        message: `Ошибка: ${error.message}`,
      }));
    }
  };

  const handleReset = () => {
    setMigration({
      jobId: null,
      progress: 0,
      message: '',
      status: 'idle',
      result: null,
      error: null,
    });
  };

  return (
    <div className="app">
      <header className="app-header">
        <h1>SQL Migration Tool</h1>
        <p>Загрузите SQL файл для миграции в PostgreSQL</p>
      </header>

      <main className="app-main">
        {migration.status === 'idle' || migration.status === 'error' ? (
          <FileUpload onFileSelect={handleFileUpload} error={migration.error} />
        ) : (
          <MigrationProgress
            migration={migration}
            onReset={handleReset}
          />
        )}
      </main>

      <footer className="app-footer">
        <p>Поддерживаются файлы .sql и .msql</p>
      </footer>
    </div>
  );
}

export default App;
