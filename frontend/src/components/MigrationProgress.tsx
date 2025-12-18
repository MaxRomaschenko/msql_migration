import './MigrationProgress.css';

interface MigrationStatus {
  jobId: string | null;
  progress: number;
  message: string;
  status: 'idle' | 'uploading' | 'processing' | 'completed' | 'error';
  result: any;
  error: string | null;
}

interface MigrationProgressProps {
  migration: MigrationStatus;
  onReset: () => void;
}

function MigrationProgress({ migration, onReset }: MigrationProgressProps) {
  const getStatusIcon = () => {
    switch (migration.status) {
      case 'uploading':
        return '📤';
      case 'processing':
        return '⚙️';
      case 'completed':
        return '✅';
      case 'error':
        return '❌';
      default:
        return '⏳';
    }
  };

  const getStatusColor = () => {
    switch (migration.status) {
      case 'uploading':
        return '#2196F3';
      case 'processing':
        return '#FF9800';
      case 'completed':
        return '#4CAF50';
      case 'error':
        return '#F44336';
      default:
        return '#9E9E9E';
    }
  };

  return (
    <div className="progress-container">
      <div className="progress-header">
        <span className="status-icon">{getStatusIcon()}</span>
        <h2>
          {migration.status === 'uploading' && 'Загрузка файла...'}
          {migration.status === 'processing' && 'Обработка миграции...'}
          {migration.status === 'completed' && 'Миграция завершена!'}
          {migration.status === 'error' && 'Ошибка миграции'}
        </h2>
      </div>

      {migration.status === 'processing' && (
        <div className="progress-bar-container">
          <div className="progress-bar">
            <div
              className="progress-fill"
              style={{
                width: `${migration.progress}%`,
                backgroundColor: getStatusColor(),
              }}
            />
          </div>
          <div className="progress-text">
            {migration.progress}% - {migration.message}
          </div>
        </div>
      )}

      {migration.status === 'completed' && migration.result && (
        <div className="result-container">
          <div className="result-card">
            <h3>Результаты миграции:</h3>
            <div className="result-stats">
              <div className="stat-item">
                <span className="stat-label">Создано таблиц:</span>
                <span className="stat-value">{migration.result.tablesCreated}</span>
              </div>
              <div className="stat-item">
                <span className="stat-label">Заполнено таблиц:</span>
                <span className="stat-value">{migration.result.tablesFilled}</span>
              </div>
              <div className="stat-item">
                <span className="stat-label">Всего INSERT запросов:</span>
                <span className="stat-value">{migration.result.totalInserts}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {migration.status === 'error' && (
        <div className="error-container">
          <div className="error-card">
            <span className="error-icon">⚠️</span>
            <p className="error-text">{migration.error || migration.message}</p>
          </div>
        </div>
      )}

      <div className="progress-message">
        {migration.message && <p>{migration.message}</p>}
      </div>

      {(migration.status === 'completed' || migration.status === 'error') && (
        <button className="reset-button" onClick={onReset}>
          Загрузить новый файл
        </button>
      )}
    </div>
  );
}

export default MigrationProgress;
