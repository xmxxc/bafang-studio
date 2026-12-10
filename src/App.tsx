import { useCallback, useEffect, useRef, useState } from 'react';
import { BookOpen, ChartNoAxesCombined, Moon, Settings, Sun } from 'lucide-react';
import { GlowGrid } from './components/GlowGrid';
import { ThemeProvider, useTheme } from './services/ThemeContext';
import { core, CoreError, type StudioAccount } from './core/client';
import Login from './core/Login';
import Ledger from './core/Ledger';
import Markets from './core/Markets';
import FundInfo from './core/FundInfo';
import AccountSettings from './core/AccountSettings';
import { clearGitHubLinkReturn, returningFromGitHubLink } from './core/settings/github-return';
import './core/shell.css';

type Tab = 'holding' | 'markets' | 'settings';
type Session =
  | { state: 'loading' | 'signedOut' | 'error' }
  | { state: 'active'; account: StudioAccount };

function Authenticated({ account, onLogout }: { account: StudioAccount; onLogout: () => void }) {
  const [tab, setTab] = useState<Tab>(() =>
    returningFromGitHubLink(account.id) ? 'settings' : 'holding',
  );
  useEffect(clearGitHubLinkReturn, []);
  const [fund, setFund] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const { theme, setMode } = useTheme();
  const onChange = useCallback(() => setRevision((value) => value + 1), []);
  const navigate = (next: Tab) => {
    setFund(null);
    setTab(next);
  };
  const tabs = [
    { id: 'holding' as const, label: '持仓', icon: BookOpen },
    { id: 'markets' as const, label: '自选 / 行情', icon: ChartNoAxesCombined },
    { id: 'settings' as const, label: '个人设置', icon: Settings },
  ];
  return (
    <div className="app-shell font-sans transition-colors">
      <GlowGrid aria-hidden="true" />
      <div className="app-shell__content">
        <header
          className="glass-nav core-header"
          style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
        >
          <div className="core-header__inner">
            <button
              className="core-brand"
              onClick={() => navigate('holding')}
              aria-label="返回持仓"
            >
              <img src={`${import.meta.env.BASE_URL}mark.svg`} alt="" width="32" height="32" />
              <strong>八方来财</strong>
            </button>
            <span className="core-header__account">{account.nickname || '我的账本'}</span>
            <button
              className="core-theme"
              onClick={() => setMode(theme === 'dark' ? 'light' : 'dark')}
              aria-label={theme === 'dark' ? '切换浅色主题' : '切换深色主题'}
            >
              {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
            </button>
          </div>
        </header>
        <main className="app-stage">
          <div className="app-stage__main">
            {fund ? (
              <FundInfo code={fund} onBack={() => setFund(null)} />
            ) : tab === 'holding' ? (
              <Ledger account={account} onFund={setFund} revision={revision} onChange={onChange} />
            ) : tab === 'markets' ? (
              <Markets account={account} onFund={setFund} revision={revision} onChange={onChange} />
            ) : (
              <AccountSettings account={account} onLogout={onLogout} onChange={onChange} />
            )}
          </div>
        </main>
        <nav aria-label="主导航" className="glass-nav core-nav">
          <div>
            {tabs.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                onClick={() => navigate(id)}
                aria-current={!fund && tab === id ? 'page' : undefined}
                className={tab === id ? 'active' : ''}
              >
                <Icon size={19} />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </nav>
      </div>
    </div>
  );
}

function AppContent() {
  const [session, setSession] = useState<Session>({ state: 'loading' });
  const generation = useRef(0);
  const refresh = useCallback(async () => {
    const current = ++generation.current;
    try {
      const result = await core<{ user: StudioAccount }>('/v1/me');
      if (current === generation.current) setSession({ state: 'active', account: result.user });
    } catch (error) {
      if (current !== generation.current) return;
      if (error instanceof CoreError && error.status === 401) {
        clearGitHubLinkReturn();
        setSession({ state: 'signedOut' });
      } else setSession({ state: 'error' });
    }
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  useEffect(() => {
    const unauthorized = () => {
      clearGitHubLinkReturn();
      generation.current += 1;
      setSession({ state: 'signedOut' });
    };
    window.addEventListener('core:unauthorized', unauthorized);
    return () => window.removeEventListener('core:unauthorized', unauthorized);
  }, []);
  if (session.state === 'active')
    return (
      <Authenticated
        key={session.account.id}
        account={session.account}
        onLogout={() => {
          clearGitHubLinkReturn();
          generation.current += 1;
          setSession({ state: 'signedOut' });
        }}
      />
    );
  return (
    <div className="app-shell core-auth-shell">
      <GlowGrid aria-hidden="true" />
      <main className="app-shell__content core-auth-content">
        {session.state === 'loading' ? (
          <p role="status">正在检查登录状态…</p>
        ) : session.state === 'error' ? (
          <section className="glass-card core-session-error">
            <h1>无法连接账户服务</h1>
            <p>请检查网络后重试。</p>
            <button
              className="core-primary"
              onClick={() => {
                setSession({ state: 'loading' });
                void refresh();
              }}
            >
              重试
            </button>
          </section>
        ) : (
          <Login onAuthenticated={refresh} />
        )}
      </main>
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AppContent />
    </ThemeProvider>
  );
}
