import { Link } from 'react-router'

export default function NotFound() {
  return (
    <div className="py-16 text-center">
      <p className="text-sm font-semibold text-brand-700">404</p>
      <h1 className="mt-2 text-2xl font-semibold text-slate-900">Page not found</h1>
      <p className="mt-2 text-sm text-slate-500">The page you’re looking for doesn’t exist.</p>
      <Link to="/" className="mt-6 inline-block text-sm font-medium text-brand-700 hover:text-brand-800">
        Back to home
      </Link>
    </div>
  )
}
