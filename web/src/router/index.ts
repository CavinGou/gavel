import { createRouter, createWebHashHistory } from 'vue-router'
import Home from '../views/Home.vue'
import MultiplayerRoom from '../views/MultiplayerRoom.vue'
import CollectionBook from '../views/CollectionBook.vue'
import Warehouse from '../views/Warehouse.vue'
import ItemGridDemo from '../components/ItemGridDemo.vue'

const routes = [
  { path: '/', name: 'home', component: Home },
  { path: '/venue', redirect: '/rooms' },
  { path: '/rooms', name: 'rooms', component: MultiplayerRoom },
  { path: '/prepare', redirect: '/venue' },
  { path: '/bidding', redirect: '/venue' },
  { path: '/settlement/:id?', redirect: '/venue' },
  { path: '/book', name: 'book', component: CollectionBook },
  { path: '/warehouse', name: 'warehouse', component: Warehouse },
  { path: '/demo/grid', name: 'gridDemo', component: ItemGridDemo },
]

export const router = createRouter({
  history: createWebHashHistory(),
  routes,
})

export function nav(name: string): void {
  router.push({ name })
}
