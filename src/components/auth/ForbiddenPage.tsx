import { ShieldAlert } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'

export function ForbiddenPage() {
  return (
    <EmptyState
      icon={ShieldAlert}
      title="Access denied"
      message="You do not have permission to view this page. Contact your administrator if you believe this is an error."
      action={
        <Link to="/">
          <Button variant="secondary">Go to home</Button>
        </Link>
      }
    />
  )
}
