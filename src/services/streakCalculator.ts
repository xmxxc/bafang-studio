import type { FundStreak } from '../types';

/**
 * 从每日涨跌幅数组计算连涨/连跌天数。
 * @param changes 每日涨跌幅数组，索引 0 为最近一个交易日
 * @returns 连涨/连跌信息；天数 < 2 或首个有效值为平盘时返回 null
 */
export function computeStreak(changes: number[]): FundStreak | null {
  if (changes.length === 0) return null;

  const dir = classifyChange(changes[0]);
  if (!dir) return null;

  let days = 1;
  for (let i = 1; i < changes.length; i++) {
    if (classifyChange(changes[i]) !== dir) break;
    days++;
  }

  return days >= 2 ? { days, direction: dir } : null;
}

/**
 * 将涨跌幅归类为方向。
 * > 0 → 'up', < 0 → 'down', === 0 → null（平盘）
 */
function classifyChange(change: number): 'up' | 'down' | null {
  if (change > 0) return 'up';
  if (change < 0) return 'down';
  return null;
}
