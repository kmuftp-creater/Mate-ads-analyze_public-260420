import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer, Legend } from 'recharts';

const COLORS = { image: '#4A90E2', video: '#F06292', carousel: '#FFB74D' };
const LABELS = { image: '圖片', video: '影片', carousel: '輪播' };

export default function FormatPieChart({ distribution = [] }) {
  if (distribution.length === 0) return null;

  const data = distribution.map((d) => ({
    name: LABELS[d.format] || d.format,
    value: d.count,
    format: d.format,
  }));

  return (
    <div className="bg-surface dark:bg-dark-surface rounded-[12px] shadow-sm border border-border dark:border-dark-border p-5">
      <h3 className="text-sm font-semibold text-text dark:text-dark-text mb-4">廣告格式分佈</h3>
      <ResponsiveContainer width="100%" height={250}>
        <PieChart>
          <Pie data={data} cx="50%" cy="50%" outerRadius={80} dataKey="value"
            label={({ name, value }) => `${value}`}>
            {data.map((entry) => (
              <Cell key={entry.format} fill={COLORS[entry.format] || '#9CA3AF'} />
            ))}
          </Pie>
          <Tooltip
            contentStyle={{
              backgroundColor: 'var(--color-surface)',
              border: '1px solid var(--color-border)',
              borderRadius: '8px',
            }}
          />
          <Legend
            formatter={(value) => <span style={{ color: '#9CA3AF', fontSize: '12px' }}>{value}</span>}
          />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}
