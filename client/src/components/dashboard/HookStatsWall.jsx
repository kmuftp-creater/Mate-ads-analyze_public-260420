import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell } from 'recharts';

const COLORS = ['#4A90E2', '#6366F1', '#8B5CF6', '#A855F7', '#C084FC', '#D8B4FE', '#E9D5FF', '#F3E8FF', '#818CF8', '#93C5FD'];

export default function HookStatsWall({ hooks = [] }) {
  if (hooks.length === 0) return null;

  const data = hooks.map((h) => ({
    hook: h.hook.length > 40 ? h.hook.substring(0, 40) + '...' : h.hook,
    fullHook: h.hook,
    count: h.count,
  }));

  return (
    <div className="bg-surface dark:bg-dark-surface rounded-[12px] shadow-sm border border-border dark:border-dark-border p-5">
      <h3 className="text-sm font-semibold text-text dark:text-dark-text mb-4">Top 10 Hook 文案</h3>
      <ResponsiveContainer width="100%" height={300}>
        <BarChart data={data} layout="vertical" margin={{ left: 20, right: 20 }}>
          <XAxis type="number" tick={{ fill: '#9CA3AF' }} />
          <YAxis type="category" dataKey="hook" width={250} tick={{ fontSize: 11, fill: '#9CA3AF' }} />
          <Tooltip
            content={({ payload }) => {
              if (!payload || !payload[0]) return null;
              return (
                <div className="bg-surface dark:bg-dark-surface border border-border dark:border-dark-border rounded-[8px] p-3 shadow-lg max-w-xs">
                  <p className="text-xs text-text dark:text-dark-text mb-1">{payload[0].payload.fullHook}</p>
                  <p className="text-sm font-bold text-brand">出現 {payload[0].value} 次</p>
                </div>
              );
            }}
          />
          <Bar dataKey="count" radius={[0, 4, 4, 0]}>
            {data.map((_, i) => (
              <Cell key={i} fill={COLORS[i % COLORS.length]} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
