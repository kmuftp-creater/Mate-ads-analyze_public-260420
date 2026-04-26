import AdCard from './AdCard';

export default function AdGrid({ ads, onAdClick, selectedIds, onToggleSelect }) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
      {ads.map((ad, i) => (
        <AdCard
          key={ad.id || i}
          ad={ad}
          onClick={onAdClick}
          isSelected={selectedIds?.has(ad.id)}
          onToggleSelect={onToggleSelect}
        />
      ))}
    </div>
  );
}
