import { AuthProvider } from './auth/AuthProvider'
import { readDevAuthState } from './auth/dev-auth'
import { RouteView } from './app/RouteView'
import { RouterProvider } from './router/RouterProvider'

function App() {
  return (
    <RouterProvider>
      <AuthProvider initialState={readDevAuthState()}>
        <RouteView />
      </AuthProvider>
    </RouterProvider>
  )
}

export default App
