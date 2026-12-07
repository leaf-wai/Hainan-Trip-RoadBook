import React, { useEffect, useState } from 'react';
import { CheckCircle2, ExternalLink, KeyRound, Lock, ShieldCheck, Trash2, X } from 'lucide-react';
import { AmapConfigInput, AmapServerStatus } from '../types/roadbook';

interface AmapConfigModalProps {
  open: boolean;
  status: AmapServerStatus;
  onClose: () => void;
  onSave: (payload: AmapConfigInput) => Promise<void>;
  onClear: () => Promise<void>;
}

export const AmapConfigModal: React.FC<AmapConfigModalProps> = ({
  open,
  status,
  onClose,
  onSave,
  onClear,
}) => {
  // Transient write-only inputs: never prefilled with stored secrets and always cleared on close/save
  const [keyInput, setKeyInput] = useState('');
  const [securityCodeInput, setSecurityCodeInput] = useState('');
  const [useRealDriving, setUseRealDriving] = useState(status.useRealDriving);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (open) {
      setKeyInput('');
      setSecurityCodeInput('');
      setUseRealDriving(status.useRealDriving);
      setErrorMsg('');
    }
  }, [open, status.useRealDriving]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedKey = keyInput.trim();
    const trimmedSec = securityCodeInput.trim();

    if (!status.configured && !trimmedKey) {
      setErrorMsg('请输入高德 Web 端 Key');
      return;
    }

    setSubmitting(true);
    setErrorMsg('');
    try {
      await onSave({
        ...(trimmedKey ? { key: trimmedKey } : {}),
        ...(trimmedSec ? { securityJsCode: trimmedSec } : {}),
        useRealDriving,
      });
      setKeyInput('');
      setSecurityCodeInput('');
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '保存失败，请确认后端服务运行正常');
    } finally {
      setSubmitting(false);
    }
  };

  const handleClearServerKey = async () => {
    setSubmitting(true);
    setErrorMsg('');
    try {
      await onClear();
      setKeyInput('');
      setSecurityCodeInput('');
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '清除失败');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="高德地图服务端密钥配置"
      className="fixed inset-0 z-[2000] flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 bg-[#FAF8F4]">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#0E6B74] text-white">
              <KeyRound className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">高德地图服务端配置</h3>
              <p className="text-[11px] text-slate-500">
                密钥仅保存在服务端，提交后不在前端回显展示
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {/* Current Server Storage Status */}
          <div
            className={`rounded-xl border p-3 text-xs ${
              status.configured
                ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
                : 'border-slate-200 bg-slate-50 text-slate-600'
            }`}
          >
            <div className="flex items-center gap-2 font-semibold">
              {status.configured ? (
                <>
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                  <span>高德 Key 已安全保存在服务端（前端已隐藏）</span>
                </>
              ) : (
                <>
                  <Lock className="h-4 w-4 text-slate-500 shrink-0" />
                  <span>服务端尚未配置高德 Key（当前使用预览底图）</span>
                </>
              )}
            </div>
            {status.configured && (
              <div className="mt-1.5 pl-6 text-[11px] text-emerald-800/85 space-y-0.5">
                <div>
                  安全密钥代理：{status.hasSecurityCode ? '已配置（经 /api/amap-service 服务端注入）' : '未配置'}
                </div>
                <div>如需更换密钥，在下方重新输入并保存即可覆盖；留空则保留原服务端密钥。</div>
              </div>
            )}
          </div>

          <div className="rounded-xl bg-teal-50/60 p-3 text-xs text-slate-700 leading-relaxed border border-teal-100">
            <p className="font-semibold text-[#0E6B74] mb-1">获取方式（免费）：</p>
            <ol className="list-decimal list-inside space-y-0.5 text-[11.5px]">
              <li>
                前往{' '}
                <a
                  href="https://console.amap.com/dev/key/app"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-0.5 font-semibold text-[#0E6B74] underline"
                >
                  高德开放平台控制台
                  <ExternalLink className="h-3 w-3" />
                </a>
              </li>
              <li>创建应用 → 添加 Key → 选择「Web端 (JS API)」</li>
              <li>
                填入下方后将保存在服务端存储中（本地模式写入{' '}
                <code className="font-mono">server/data/amap-config.json</code>，Cloudflare Pages 写入 KV）
              </li>
            </ol>
          </div>

          <div>
            <label className="mb-1 flex items-center justify-between text-xs font-semibold text-slate-700">
              <span>高德 Web 端 Key</span>
              {status.configured && (
                <span className="text-[11px] font-medium text-emerald-700">已保存 · 留空保持不变</span>
              )}
            </label>
            <input
              type="password"
              autoComplete="new-password"
              value={keyInput}
              onChange={(e) => setKeyInput(e.target.value)}
              placeholder={
                status.configured
                  ? '已安全保存于服务端（如需更换请重新输入）'
                  : '请输入高德 Web 端 (JS API) Key'
              }
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono focus:border-[#0E6B74] focus:outline-none focus:ring-2 focus:ring-[#0E6B74]/15"
            />
          </div>

          <div>
            <label className="mb-1 flex items-center justify-between text-xs font-semibold text-slate-700">
              <span>安全密钥 (securityJsCode)</span>
              {status.hasSecurityCode && (
                <span className="text-[11px] font-medium text-emerald-700">已保存 · 留空保持不变</span>
              )}
            </label>
            <input
              type="password"
              autoComplete="new-password"
              value={securityCodeInput}
              onChange={(e) => setSecurityCodeInput(e.target.value)}
              placeholder={
                status.hasSecurityCode
                  ? '已通过服务端代理保护（如需更换请重新输入）'
                  : '请输入高德安全密钥（仅存服务端，不发往前端）'
              }
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono focus:border-[#0E6B74] focus:outline-none focus:ring-2 focus:ring-[#0E6B74]/15"
            />
          </div>

          <label className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2.5 cursor-pointer hover:bg-slate-50">
            <div>
              <div className="text-xs font-semibold text-slate-800">启用真实驾车公路轨迹规划</div>
              <div className="text-[11px] text-slate-500">
                调用 AMap.Driving 沿海南环岛公路计算精确里程与耗时
              </div>
            </div>
            <input
              type="checkbox"
              checked={useRealDriving}
              onChange={(e) => setUseRealDriving(e.target.checked)}
              className="h-4 w-4 accent-[#0E6B74]"
            />
          </label>

          {errorMsg && <p className="text-xs font-medium text-rose-600">{errorMsg}</p>}

          <div className="flex items-center justify-between pt-2">
            {status.configured ? (
              <button
                type="button"
                disabled={submitting}
                onClick={handleClearServerKey}
                className="inline-flex items-center gap-1 text-xs font-medium text-rose-600 hover:text-rose-800 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                清除服务端 Key
              </button>
            ) : (
              <span className="text-[11px] text-slate-400">服务端持久化存储</span>
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0E6B74] px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[#0B565D] disabled:opacity-60 transition"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                {submitting ? '保存中...' : '保存至服务端'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
