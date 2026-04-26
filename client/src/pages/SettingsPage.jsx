import { useState, useEffect } from 'react';
import api, { verifyAdmin, isAdminLoggedIn, logoutAdmin } from '../api/client';
import LoadingSpinner from '../components/common/LoadingSpinner';

const API_PROVIDERS = [
  { value: 'cloudinary', label: 'Cloudinary', hasSecret: true, placeholder: 'API Key' },
  // Meta Ad Library provider 底層仍保留，但前端不曝光（僅政治/社會廣告可用）
];

const CRON_PRESETS = [
  { value: '0 3 * * 1', label: '每週一凌晨 3 點' },
  { value: '0 3 * * *', label: '每天凌晨 3 點' },
  { value: '0 3 1 * *', label: '每月 1 號凌晨 3 點' },
  { value: '0 */6 * * *', label: '每 6 小時' },
];

export default function SettingsPage() {
  // 所有 hooks 必須在最上方，不能放在條件判斷之後
  const [authed, setAuthed] = useState(isAdminLoggedIn());
  const [authInput, setAuthInput] = useState('');
  const [authError, setAuthError] = useState('');
  const [tab, setTab] = useState('apify');
  const [accounts, setAccounts] = useState([]);
  const [apiKeys, setApiKeys] = useState([]);
  const [backupSettings, setBackupSettings] = useState(null);
  const [backupLogs, setBackupLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [backupRunning, setBackupRunning] = useState(false);
  const [backupMsg, setBackupMsg] = useState(null);

  // Apify form
  const [newLabel, setNewLabel] = useState('');
  const [newToken, setNewToken] = useState('');

  // API key form
  const [newProvider, setNewProvider] = useState('cloudinary');
  const [newApiKey, setNewApiKey] = useState('');
  const [newApiSecret, setNewApiSecret] = useState('');

  // Backup form edits
  const [bkEdit, setBkEdit] = useState({});

  const fetchAll = async () => {
    setLoading(true);
    try {
      const [accRes, keyRes, bkRes, logRes] = await Promise.all([
        api.get('/apify-accounts'),
        api.get('/api-keys'),
        api.get('/backup/settings').catch(() => ({ data: null })),
        api.get('/backup/logs').catch(() => ({ data: { logs: [] } })),
      ]);
      setAccounts(accRes.data.accounts);
      setApiKeys(keyRes.data.apiKeys);
      if (bkRes.data) {
        setBackupSettings(bkRes.data);
        setBkEdit(bkRes.data);
      }
      setBackupLogs(logRes.data.logs || []);
      setError(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { if (authed) fetchAll(); }, [authed]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setAuthError('');
    try {
      const valid = await verifyAdmin(authInput);
      if (valid) setAuthed(true);
    } catch {
      setAuthError('密碼錯誤');
    }
  };

  if (!authed) {
    return (
      <div className="max-w-sm mx-auto mt-20">
        <h2 className="text-lg font-bold text-text dark:text-dark-text mb-4">管理員登入</h2>
        <form onSubmit={handleLogin} className="bg-surface dark:bg-dark-surface rounded-[12px] shadow-sm border border-border dark:border-dark-border p-6 space-y-4">
          <div>
            <label className="block text-xs text-gray-500 dark:text-gray-400 mb-1">管理員密碼</label>
            <input type="password" value={authInput} onChange={(e) => setAuthInput(e.target.value)}
              placeholder="請輸入 ADMIN_TOKEN"
              className="w-full border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-text dark:text-dark-text rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand" />
          </div>
          {authError && <p className="text-sm text-red-600">{authError}</p>}
          <button type="submit" className="w-full bg-brand text-white px-4 py-2 rounded-[8px] text-sm font-medium hover:bg-brand-hover">
            登入
          </button>
          <p className="text-xs text-gray-400 dark:text-gray-500">此密碼為 .env 中的 ADMIN_TOKEN 設定值。</p>
        </form>
      </div>
    );
  }

  // ===== Apify =====
  const handleAddApify = async (e) => {
    e.preventDefault();
    if (!newLabel.trim() || !newToken.trim()) return;
    await api.post('/apify-accounts', { label: newLabel.trim(), token: newToken.trim() });
    setNewLabel(''); setNewToken('');
    fetchAll();
  };
  const handleToggleApify = async (id, active) => {
    await api.patch(`/apify-accounts/${id}`, { is_active: !active });
    fetchAll();
  };
  const handleDeleteApify = async (id) => {
    if (!confirm('確定要刪除此帳號？')) return;
    await api.delete(`/apify-accounts/${id}`);
    fetchAll();
  };

  // ===== API Keys =====
  const handleAddApiKey = async (e) => {
    e.preventDefault();
    if (!newApiKey.trim()) return;
    await api.post('/api-keys', {
      provider: newProvider, apiKey: newApiKey.trim(),
      apiSecret: newApiSecret.trim() || undefined,
    });
    setNewApiKey(''); setNewApiSecret('');
    fetchAll();
  };
  const handleToggleApiKey = async (id, active) => {
    await api.patch(`/api-keys/${id}`, { is_active: !active });
    fetchAll();
  };
  const handleDeleteApiKey = async (id) => {
    if (!confirm('確定要刪除此金鑰？')) return;
    await api.delete(`/api-keys/${id}`);
    fetchAll();
  };

  // ===== Backup =====
  const handleSaveBackup = async () => {
    try {
      await api.patch('/backup/settings', bkEdit);
      setBackupMsg('備份設定已儲存');
      fetchAll();
      setTimeout(() => setBackupMsg(null), 3000);
    } catch (err) {
      setError(err.response?.data?.error?.message || err.message);
    }
  };

  const handleRunBackup = async () => {
    setBackupRunning(true);
    setBackupMsg(null);
    try {
      const { data } = await api.post('/backup/run', {}, { timeout: 120000 });
      setBackupMsg(
        data.emailSent
          ? `備份完成，已寄送至信箱（${data.files?.join(', ')}，${data.sizeKb} KB）`
          : data.message || `備份完成（${data.files?.join(', ')}，${data.sizeKb} KB），但未設定郵件所以未寄送`
      );
      fetchAll();
    } catch (err) {
      setBackupMsg(`備份失敗：${err.response?.data?.error?.message || err.message}`);
    } finally {
      setBackupRunning(false);
    }
  };

  const handleDownload = async () => {
    try {
      const response = await api.get('/backup/download', { responseType: 'blob', timeout: 120000 });
      const contentType = response.headers['content-type'] || '';

      if (contentType.includes('text/csv')) {
        const url = URL.createObjectURL(response.data);
        const a = document.createElement('a');
        const disposition = response.headers['content-disposition'] || '';
        const match = disposition.match(/filename="(.+)"/);
        a.href = url;
        a.download = match ? match[1] : `backup_${new Date().toISOString().substring(0, 10)}.csv`;
        a.click();
        URL.revokeObjectURL(url);
      } else {
        // JSON with multiple files
        const text = await response.data.text();
        const json = JSON.parse(text);
        for (const file of json.files) {
          const bytes = Uint8Array.from(atob(file.content), (c) => c.charCodeAt(0));
          const blob = new Blob([bytes], { type: 'text/csv;charset=utf-8' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = file.filename;
          a.click();
          URL.revokeObjectURL(url);
        }
      }
    } catch (err) {
      setBackupMsg(`下載失敗：${err.message}`);
    }
  };

  if (loading) return <LoadingSpinner text="載入設定..." />;
  const selectedProvider = API_PROVIDERS.find((p) => p.value === newProvider);

  // ===== 共用樣式 =====
  const card = 'bg-surface dark:bg-dark-surface rounded-[12px] shadow-sm border border-border dark:border-dark-border p-6';
  const input = 'border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-text dark:text-dark-text rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand';
  const btnPrimary = 'bg-brand text-white px-4 py-2 rounded-[8px] text-sm font-medium hover:bg-brand-hover disabled:opacity-50 transition-colors whitespace-nowrap';
  const label = 'block text-xs text-gray-500 dark:text-gray-400 mb-1';

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-bold text-text dark:text-dark-text">設定</h2>

        <button onClick={() => { logoutAdmin(); setAuthed(false); }}
          className="text-xs text-gray-400 hover:text-red-500 transition-colors">登出管理員</button>
      </div>

      {/* 分頁 */}
      <div className="flex gap-1 mb-4">
        {[
          { key: 'apify', label: 'Apify 帳號' },
          { key: 'apikeys', label: 'API 金鑰' },
          { key: 'backup', label: '備份' },
        ].map((t) => (
          <button key={t.key} onClick={() => setTab(t.key)}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
              tab === t.key ? 'bg-brand text-white'
                : 'bg-white dark:bg-dark-surface text-gray-600 dark:text-gray-300 border border-border dark:border-dark-border hover:bg-gray-50 dark:hover:bg-gray-700'
            }`}>{t.label}</button>
        ))}
      </div>

      {error && (
        <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-3 mb-4">
          <p className="text-sm text-red-700 dark:text-red-400">{error}</p>
        </div>
      )}

      {/* ===== Apify ===== */}
      {tab === 'apify' && (
        <div className={card}>
          <p className="text-xs text-gray-400 dark:text-gray-500 mb-4">
            新增多組 Apify 帳號，系統自動輪替使用額度最低的帳號。每月 1 號自動重置用量。
          </p>
          {accounts.length > 0 && (
            <div className="mb-6 space-y-2">
              {accounts.map((acc) => (
                <div key={acc.id} className={`flex items-center justify-between p-3 rounded-lg border ${
                  acc.is_active ? 'border-border dark:border-gray-600' : 'border-gray-100 dark:border-dark-border opacity-60'
                }`}>
                  <div className="flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-text dark:text-dark-text">{acc.label}</span>
                      <span className={`px-2 py-0.5 rounded text-xs ${acc.is_active ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' : 'bg-gray-100 text-gray-500'}`}>
                        {acc.is_active ? '啟用' : '停用'}
                      </span>
                    </div>
                    <p className="text-xs text-gray-400 mt-0.5">Token: {acc.token}</p>
                    <div className="flex items-center gap-4 mt-1">
                      <span className="text-xs text-gray-500 dark:text-gray-400">
                        ${Number(acc.monthly_usage || 0).toFixed(2)} / ${Number(acc.monthly_limit || 5).toFixed(2)}
                      </span>
                      <div className="flex-1 max-w-32 h-1.5 bg-gray-200 dark:bg-gray-600 rounded-full">
                        <div className={`h-full rounded-full ${(acc.monthly_usage / acc.monthly_limit) > 0.8 ? 'bg-red-500' : 'bg-brand'}`}
                          style={{ width: `${Math.min(100, ((acc.monthly_usage || 0) / (acc.monthly_limit || 5)) * 100)}%` }} />
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 ml-4">
                    <button onClick={() => handleToggleApify(acc.id, acc.is_active)} className="text-xs text-brand hover:underline">{acc.is_active ? '停用' : '啟用'}</button>
                    <button onClick={() => handleDeleteApify(acc.id)} className="text-xs text-red-500 hover:underline">刪除</button>
                  </div>
                </div>
              ))}
            </div>
          )}
          <form onSubmit={handleAddApify} className="border-t border-border dark:border-dark-border pt-4 space-y-3">
            <h4 className="text-xs font-medium text-gray-600 dark:text-gray-400">新增帳號</h4>
            <div className="flex gap-3">
              <input type="text" value={newLabel} onChange={(e) => setNewLabel(e.target.value)} placeholder="帳號名稱" className={input + ' flex-1'} />
              <input type="text" value={newToken} onChange={(e) => setNewToken(e.target.value)} placeholder="apify_api_..." className={input + ' flex-2'} />
              <button type="submit" disabled={!newLabel.trim() || !newToken.trim()} className={btnPrimary}>新增</button>
            </div>
          </form>
        </div>
      )}

      {/* ===== API Keys ===== */}
      {tab === 'apikeys' && (
        <div className={card}>
          <p className="text-xs text-gray-400 dark:text-gray-500 mb-4">
            每個 Provider 可新增多組金鑰，系統自動輪替。連線失敗 5 次後自動停用該組，切換下一組。
          </p>

          {/* 按 provider 分組顯示 */}
          {API_PROVIDERS.map((prov) => {
            const provKeys = apiKeys.filter((k) => k.provider === prov.value);
            if (provKeys.length === 0) return null;
            return (
              <div key={prov.value} className="mb-4">
                <h4 className="text-xs font-semibold text-gray-600 dark:text-gray-400 mb-2 flex items-center gap-2">
                  {prov.label}
                  <span className="text-xs font-normal text-gray-400">({provKeys.filter((k) => k.is_active && k.fail_count < 5).length}/{provKeys.length} 可用)</span>
                </h4>
                <div className="space-y-1.5">
                  {provKeys.map((k) => (
                    <div key={k.id} className={`flex items-center justify-between p-3 rounded-lg border ${
                      k.is_active && k.fail_count < 5
                        ? 'border-border dark:border-gray-600'
                        : 'border-gray-100 dark:border-dark-border opacity-60'
                    }`}>
                      <div className="flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-sm text-text dark:text-dark-text">{k.label || prov.label}</span>
                          {k.is_active && k.fail_count < 5 ? (
                            <span className="px-2 py-0.5 bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400 rounded text-xs">可用</span>
                          ) : k.fail_count >= 5 ? (
                            <span className="px-2 py-0.5 bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400 rounded text-xs">失敗過多</span>
                          ) : (
                            <span className="px-2 py-0.5 bg-gray-100 text-gray-500 rounded text-xs">停用</span>
                          )}
                        </div>
                        <div className="flex items-center gap-3 mt-0.5">
                          <span className="text-xs text-gray-400">Key: {k.api_key}</span>
                          {k.fail_count > 0 && (
                            <span className="text-xs text-red-400">失敗 {k.fail_count} 次</span>
                          )}
                          {k.last_used_at && (
                            <span className="text-xs text-gray-400">最後使用: {new Date(k.last_used_at).toLocaleDateString('zh-TW')}</span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 ml-4">
                        <button onClick={() => handleToggleApiKey(k.id, k.is_active)}
                          className="text-xs text-brand hover:underline">{k.is_active ? '停用' : '啟用'}</button>
                        <button onClick={() => handleDeleteApiKey(k.id)}
                          className="text-xs text-red-500 hover:underline">刪除</button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}

          <form onSubmit={handleAddApiKey} className="border-t border-border dark:border-dark-border pt-4 space-y-3">
            <h4 className="text-xs font-medium text-gray-600 dark:text-gray-400">新增金鑰</h4>
            <div className="flex gap-3 flex-wrap">
              <select value={newProvider} onChange={(e) => setNewProvider(e.target.value)} className={input}>
                {API_PROVIDERS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
              </select>
              <input type="text" value={newApiKey} onChange={(e) => setNewApiKey(e.target.value)} placeholder={selectedProvider?.placeholder || 'API Key'} className={input + ' flex-1 min-w-48'} />
              {selectedProvider?.hasSecret && (
                <input type="text" value={newApiSecret} onChange={(e) => setNewApiSecret(e.target.value)} placeholder="API Secret" className={input + ' flex-1 min-w-48'} />
              )}
              <button type="submit" disabled={!newApiKey.trim()} className={btnPrimary}>新增</button>
            </div>
            <p className="text-xs text-gray-400 dark:text-gray-500">同一個 Provider 可新增多組金鑰，系統會自動輪替使用。</p>
          </form>
        </div>
      )}

      {/* ===== 備份 ===== */}
      {tab === 'backup' && (
        <div className="space-y-4">
          {/* 一鍵操作 */}
          <div className={card}>
            <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-200 mb-3">立即操作</h3>
            <div className="flex gap-3">
              <button onClick={handleRunBackup} disabled={backupRunning}
                className={btnPrimary}>{backupRunning ? '備份中...' : '一鍵備份並寄送'}</button>
              <button onClick={handleDownload}
                className="bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 px-4 py-2 rounded-lg text-sm font-medium hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors">
                下載 CSV
              </button>
            </div>
            {backupMsg && (
              <p className={`text-sm mt-3 ${backupMsg.includes('失敗') ? 'text-red-600 dark:text-red-400' : 'text-green-600 dark:text-green-400'}`}>
                {backupMsg}
              </p>
            )}
          </div>

          {/* 定期備份設定 */}
          <div className={card}>
            <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-200 mb-3">定期備份</h3>
            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={bkEdit.is_enabled || false}
                    onChange={(e) => setBkEdit({ ...bkEdit, is_enabled: e.target.checked })}
                    className="w-4 h-4 rounded border-gray-300" />
                  <span className="text-sm text-gray-700 dark:text-gray-300">啟用定期備份</span>
                </label>
              </div>

              <div>
                <span className={label}>排程頻率</span>
                <div className="flex gap-2 flex-wrap">
                  {CRON_PRESETS.map((p) => (
                    <button key={p.value} type="button"
                      onClick={() => setBkEdit({ ...bkEdit, cron_expression: p.value })}
                      className={`px-3 py-1.5 rounded-lg text-xs border transition-colors ${
                        bkEdit.cron_expression === p.value ? 'bg-brand text-white border-brand' : 'bg-white dark:bg-gray-700 text-gray-600 dark:text-gray-300 border-gray-300 dark:border-gray-600'
                      }`}>{p.label}</button>
                  ))}
                </div>
                <input type="text" value={bkEdit.cron_expression || ''} onChange={(e) => setBkEdit({ ...bkEdit, cron_expression: e.target.value })}
                  placeholder="自訂 cron 表達式" className={input + ' mt-2 w-full'} />
              </div>
            </div>
          </div>

          {/* 郵件設定 */}
          <div className={card}>
            <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-200 mb-1">郵件設定</h3>
            <p className="text-xs text-gray-400 dark:text-gray-500 mb-3">
              設定 SMTP 寄件資訊，備份完成後自動寄送 CSV 到指定信箱。
              Gmail 使用者需到 Google 帳號設定建立「應用程式密碼」。
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <span className={label}>收件信箱</span>
                <input type="email" value={bkEdit.email_to || ''} onChange={(e) => setBkEdit({ ...bkEdit, email_to: e.target.value })} placeholder="your@email.com" className={input + ' w-full'} />
              </div>
              <div>
                <span className={label}>SMTP 主機</span>
                <input type="text" value={bkEdit.smtp_host || ''} onChange={(e) => setBkEdit({ ...bkEdit, smtp_host: e.target.value })} placeholder="smtp.gmail.com" className={input + ' w-full'} />
              </div>
              <div>
                <span className={label}>SMTP 帳號（寄件信箱）</span>
                <input type="text" value={bkEdit.smtp_user || ''} onChange={(e) => setBkEdit({ ...bkEdit, smtp_user: e.target.value })} placeholder="your@gmail.com" className={input + ' w-full'} />
              </div>
              <div>
                <span className={label}>SMTP 密碼 / 應用程式密碼</span>
                <input type="password" value={bkEdit.smtp_pass || ''} onChange={(e) => setBkEdit({ ...bkEdit, smtp_pass: e.target.value })} placeholder="xxxx xxxx xxxx xxxx" className={input + ' w-full'} />
              </div>
              <div>
                <span className={label}>SMTP Port</span>
                <input type="number" value={bkEdit.smtp_port || 587} onChange={(e) => setBkEdit({ ...bkEdit, smtp_port: parseInt(e.target.value, 10) })} className={input + ' w-32'} />
              </div>
            </div>
            <button onClick={handleSaveBackup} className={btnPrimary + ' mt-4'}>儲存備份設定</button>
            {backupSettings?.last_backup_at && (
              <p className="text-xs text-gray-400 mt-2">上次備份：{new Date(backupSettings.last_backup_at).toLocaleString('zh-TW')}</p>
            )}
          </div>

          {/* 備份記錄 */}
          {backupLogs.length > 0 && (
            <div className={card}>
              <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-200 mb-3">備份記錄</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-gray-500 dark:text-gray-400 border-b border-border dark:border-dark-border">
                      <th className="pb-2 pr-4">時間</th>
                      <th className="pb-2 pr-4">觸發方式</th>
                      <th className="pb-2 pr-4">狀態</th>
                      <th className="pb-2 pr-4">檔案</th>
                      <th className="pb-2 pr-4">大小</th>
                      <th className="pb-2">郵件</th>
                    </tr>
                  </thead>
                  <tbody>
                    {backupLogs.map((log) => (
                      <tr key={log.id} className="border-b border-gray-100 dark:border-gray-800">
                        <td className="py-2 pr-4 text-gray-700 dark:text-gray-300">{new Date(log.started_at).toLocaleString('zh-TW')}</td>
                        <td className="py-2 pr-4">
                          <span className={`px-2 py-0.5 rounded text-xs ${log.trigger_type === 'manual' ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400' : 'bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400'}`}>
                            {log.trigger_type === 'manual' ? '手動' : '排程'}
                          </span>
                        </td>
                        <td className="py-2 pr-4">
                          <span className={`px-2 py-0.5 rounded text-xs ${
                            log.status === 'success' ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400'
                            : log.status === 'running' ? 'bg-yellow-100 text-yellow-700'
                            : 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400'
                          }`}>{log.status === 'success' ? '成功' : log.status === 'running' ? '執行中' : '失敗'}</span>
                        </td>
                        <td className="py-2 pr-4 text-gray-600 dark:text-gray-400 max-w-32 truncate">{log.file_name || '-'}</td>
                        <td className="py-2 pr-4 text-gray-600 dark:text-gray-400">{log.file_size_kb ? `${log.file_size_kb} KB` : '-'}</td>
                        <td className="py-2">
                          {log.email_sent ? (
                            <span className="text-green-600 dark:text-green-400">已寄送</span>
                          ) : log.status === 'success' ? (
                            <span className="text-gray-400">未寄送</span>
                          ) : log.error_message ? (
                            <span className="text-red-500" title={log.error_message}>失敗</span>
                          ) : '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
