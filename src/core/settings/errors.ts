import { CoreError } from '../client';

const errors: Record<string, string> = {
  access_token_encryption_not_configured: '令牌保存服务尚未配置，请联系管理员。',
  access_token_not_revealable: '旧版令牌无法恢复原文。如需再次查看，请创建新令牌。',
  login_method_last: '至少需要保留一种登录方式。',
  login_method_not_found: '该登录方式已经解绑。',
  login_method_conflict: '该登录方式已关联其他有持仓的账户。',
  login_method_type_conflict: '当前账户已关联此类型的其他登录方式。',
  verification_code_expired: '验证码已过期，请重新获取。',
  verification_code_invalid: '验证码错误。',
  verification_code_used: '验证码已使用，请重新获取。',
  verification_code_max_attempts: '验证码已失效，请重新获取。',
  email_code_cooldown: '请求过于频繁，请稍后再试。',
  email_code_daily_limit: '今日验证码请求次数已用完。',
};
export function errorText(error: unknown): string {
  return error instanceof CoreError
    ? (errors[error.code] ?? `操作失败（${error.code}），请稍后重试。`)
    : '网络请求失败，请稍后重试。';
}
