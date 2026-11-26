import React, { useEffect, useState } from 'react';
import {
  loginWithEmailCode,
  loginWithPassword,
  registerWithEmail,
  sendEmailCode,
} from '../api/authApi';
import { toPlatformApiError } from '../api/errors';
import styles from './AuthPanel.module.css';

type AuthTab = 'password' | 'code' | 'register';

interface AuthPanelProps {
  onAuthenticated: () => void;
}

export function AuthPanel({ onAuthenticated }: AuthPanelProps): React.ReactElement {
  const [tab, setTab] = useState<AuthTab>('password');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [organizationName, setOrganizationName] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [sendingCode, setSendingCode] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  useEffect(() => {
    if (cooldown <= 0) {
      return;
    }
    const timer = window.setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  const switchTab = (next: AuthTab) => {
    setTab(next);
    setErrorMessage(null);
    setInfoMessage(null);
  };

  const handleSendCode = async () => {
    setErrorMessage(null);
    setInfoMessage(null);
    if (!email.trim()) {
      setErrorMessage('请先输入邮箱地址');
      return;
    }
    setSendingCode(true);
    try {
      const purpose = tab === 'register' ? 'REGISTER' : 'LOGIN';
      const res = await sendEmailCode({ email: email.trim(), purpose });
      setInfoMessage(res.message || '验证码已发送，请查收 QQ 邮箱');
      setCooldown(res.cooldownSeconds || 60);
    } catch (err) {
      const apiErr = toPlatformApiError(err);
      setErrorMessage(apiErr.message);
    } finally {
      setSendingCode(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setInfoMessage(null);
    setSubmitting(true);
    try {
      if (tab === 'password') {
        await loginWithPassword({ email: email.trim(), password });
      } else if (tab === 'code') {
        await loginWithEmailCode({ email: email.trim(), code: code.trim() });
      } else {
        await registerWithEmail({
          email: email.trim(),
          code: code.trim(),
          password,
          displayName: displayName.trim() || undefined,
          organizationName: organizationName.trim() || undefined,
        });
      }
      onAuthenticated();
    } catch (err) {
      const apiErr = toPlatformApiError(err);
      setErrorMessage(apiErr.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className={styles.wrapper} data-testid="auth-panel" aria-label="账号登录与注册">
      <h1 className={styles.title}>登录 KnowSphere</h1>
      <p className={styles.subtitle}>
        支持 QQ 邮箱验证码注册与登录，密码经 BCrypt 加密存储，会话通过 HttpOnly Cookie 安全托管。
      </p>

      <div className={styles.tabs} role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'password'}
          className={`${styles.tab} ${tab === 'password' ? styles.tabActive : ''}`}
          onClick={() => switchTab('password')}
        >
          密码登录
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'code'}
          className={`${styles.tab} ${tab === 'code' ? styles.tabActive : ''}`}
          onClick={() => switchTab('code')}
        >
          验证码登录
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'register'}
          className={`${styles.tab} ${tab === 'register' ? styles.tabActive : ''}`}
          onClick={() => switchTab('register')}
        >
          邮箱注册
        </button>
      </div>

      <form className={styles.form} onSubmit={(e) => void handleSubmit(e)}>
        {errorMessage ? (
          <div className={styles.errorBox} role="alert" data-testid="auth-error">
            {errorMessage}
          </div>
        ) : null}
        {infoMessage ? (
          <div className={styles.successBox} role="status" data-testid="auth-info">
            {infoMessage}
          </div>
        ) : null}

        <div className={styles.field}>
          <label htmlFor="auth-email" className={styles.label}>
            邮箱地址
          </label>
          <input
            id="auth-email"
            type="email"
            required
            className={styles.input}
            placeholder="例如：2959129749@qq.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>

        {tab === 'code' || tab === 'register' ? (
          <div className={styles.field}>
            <label htmlFor="auth-code" className={styles.label}>
              邮箱验证码（6 位数字）
            </label>
            <div className={styles.codeRow}>
              <input
                id="auth-code"
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                className={styles.input}
                placeholder="输入收到的 6 位验证码"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
              <button
                type="button"
                className={styles.codeBtn}
                disabled={sendingCode || cooldown > 0}
                onClick={() => void handleSendCode()}
              >
                {sendingCode ? '发送中...' : cooldown > 0 ? `${cooldown}s 后重发` : '发送验证码'}
              </button>
            </div>
          </div>
        ) : null}

        {tab === 'password' || tab === 'register' ? (
          <div className={styles.field}>
            <label htmlFor="auth-password" className={styles.label}>
              登录密码{tab === 'register' ? '（至少 8 位）' : ''}
            </label>
            <input
              id="auth-password"
              type="password"
              minLength={8}
              required
              className={styles.input}
              placeholder={tab === 'register' ? '设置 8 位以上安全密码' : '输入账号密码'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
        ) : null}

        {tab === 'register' ? (
          <>
            <div className={styles.field}>
              <label htmlFor="auth-display-name" className={styles.label}>
                用户昵称（可选）
              </label>
              <input
                id="auth-display-name"
                type="text"
                maxLength={120}
                className={styles.input}
                placeholder="不填默认取邮箱前缀"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
              />
            </div>

            <div className={styles.field}>
              <label htmlFor="auth-org-name" className={styles.label}>
                创建组织与团队空间（可选）
              </label>
              <input
                id="auth-org-name"
                type="text"
                maxLength={120}
                className={styles.input}
                placeholder="填写后注册时自动创建该组织及默认团队空间"
                value={organizationName}
                onChange={(e) => setOrganizationName(e.target.value)}
              />
              <p className={styles.hint}>
                若你的邮箱已被其他组织邀请，注册完成后将自动加入对应组织与团队空间。
              </p>
            </div>
          </>
        ) : null}

        <button type="submit" className={styles.submitBtn} disabled={submitting}>
          {submitting
            ? '提交中...'
            : tab === 'register'
              ? '完成注册并登录'
              : tab === 'code'
                ? '验证码登录'
                : '密码登录'}
        </button>
      </form>
    </section>
  );
}
