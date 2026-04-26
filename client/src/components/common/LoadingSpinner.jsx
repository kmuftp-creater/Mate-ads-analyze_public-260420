export default function LoadingSpinner({ text = '載入中...' }) {
  return (
    <div className="flex items-center justify-center p-8">
      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-brand mr-3"></div>
      <span className="text-gray-500">{text}</span>
    </div>
  );
}
