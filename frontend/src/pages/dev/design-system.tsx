import React, { useState } from 'react'
import type { GetStaticProps } from 'next'
import Head from 'next/head'
import { useLanguage } from '@/contexts/LanguageContext'
import { LanguageSwitcher } from '@/components/shared/LanguageSwitcher'
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Chip,
  EmptyState,
  ErrorState,
  Input,
  RatingStars,
  Select,
  Skeleton,
  Spinner,
  Textarea,
} from '@/components/ui'
import {
  CategoryTile,
  EcoBadgeChip,
  FilterPanel,
  INITIAL_FILTER_STATE,
  ImageGallery,
  SearchBar,
  SectionHeader,
  ServiceCard,
  ServiceCardSkeleton,
  ServiceFilterState,
  StickyBookBar,
} from '@/components/services'

export const getStaticProps: GetStaticProps = async () => {
  if (process.env.NODE_ENV === 'production') {
    return { notFound: true }
  }
  return { props: {} }
}

const COLOR_TOKENS = [
  { name: 'lake', hex: '#0B5D8A', className: 'bg-lake text-white' },
  { name: 'lake-dark', hex: '#083D5C', className: 'bg-lake-dark text-white' },
  { name: 'lake-light', hex: '#E3F0F7', className: 'bg-lake-light text-lake-dark' },
  { name: 'eco', hex: '#2E7D4F', className: 'bg-eco text-white' },
  { name: 'eco-light', hex: '#E6F2EA', className: 'bg-eco-light text-eco' },
  { name: 'amber', hex: '#E9A23B', className: 'bg-amber text-text-primary' },
  { name: 'sand', hex: '#F6F1E7', className: 'bg-sand text-text-primary border border-surface-border' },
  { name: 'danger', hex: '#C0392B', className: 'bg-danger text-white' },
  { name: 'warning', hex: '#B7791F', className: 'bg-warning text-white' },
]

export default function DesignSystemPage() {
  const { t } = useLanguage()
  const [interactiveRating, setInteractiveRating] = useState(4)
  const [selectedCategory, setSelectedCategory] = useState('')
  const [showChip, setShowChip] = useState(true)
  const [showDismissibleAlert, setShowDismissibleAlert] = useState(true)
  const [filterState, setFilterState] = useState<ServiceFilterState>(INITIAL_FILTER_STATE)

  if (process.env.NODE_ENV === 'production') {
    return null
  }

  return (
    <>
      <Head>
        <title>{t('designSystem.title', 'Lake Tana Design System')}</title>
      </Head>

      <div className="min-h-screen bg-sand/40 dark:bg-surface-dark py-10">
        <div className="container space-y-10">
          {/* Header */}
          <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-surface-border pb-6">
            <div>
              <h1 className="text-3xl font-extrabold text-text-primary tracking-tight">
                {t('designSystem.title', 'Lake Tana Design System')}
              </h1>
              <p className="text-sm text-text-secondary mt-1">
                {t(
                  'designSystem.subtitle',
                  'Development-only showcase of design tokens, typography, and accessible UI primitives.'
                )}
              </p>
            </div>
            <LanguageSwitcher />
          </header>

          {/* 1. Color Tokens */}
          <section className="space-y-4">
            <h2 className="text-xl font-bold text-text-primary">
              {t('designSystem.tokensTitle', 'Color & Surface Tokens')}
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-9 gap-3">
              {COLOR_TOKENS.map((token) => (
                <div
                  key={token.name}
                  className="rounded-card overflow-hidden shadow-card border border-surface-border bg-surface"
                >
                  <div className={`h-16 flex items-end p-2 text-xs font-semibold ${token.className}`}>
                    {token.name}
                  </div>
                  <div className="p-2 text-[11px] font-mono text-text-secondary">{token.hex}</div>
                </div>
              ))}
            </div>
          </section>

          {/* 2. Typography */}
          <section className="space-y-4">
            <h2 className="text-xl font-bold text-text-primary">
              {t('designSystem.typographyTitle', 'Typography (Inter & Noto Sans Ethiopic)')}
            </h2>
            <Card>
              <CardContent className="pt-6 space-y-3">
                <p className="text-2xl font-bold text-text-primary">
                  {t('home.heroTitle', 'Discover the Timeless Wonder of Lake Tana')}
                </p>
                <p className="text-lg font-medium font-ethiopic text-lake-dark dark:text-lake-light">
                  {t(
                    'designSystem.sampleEthiopic',
                    'ጣና ሐይቅ — ዘላቂ ኢኮ-ቱሪዝም እና የባህል ቅርስ ጥበቃ'
                  )}
                </p>
                <p className="text-sm text-text-secondary">
                  {t('home.heroSubtitle', 'Explore 14th-century island monasteries and eco-adventures.')}
                </p>
              </CardContent>
            </Card>
          </section>

          {/* 3. Buttons */}
          <section className="space-y-4">
            <h2 className="text-xl font-bold text-text-primary">
              {t('designSystem.buttonsTitle', 'Buttons')}
            </h2>
            <Card>
              <CardContent className="pt-6 space-y-4">
                <div className="flex flex-wrap items-center gap-3">
                  <Button variant="primary">{t('designSystem.primaryBtn', 'Primary')}</Button>
                  <Button variant="secondary">{t('designSystem.secondaryBtn', 'Secondary')}</Button>
                  <Button variant="accent">{t('common.bookNow', 'Book Now')}</Button>
                  <Button variant="outline">{t('common.learnMore', 'Learn More')}</Button>
                  <Button variant="ghost">{t('designSystem.ghostBtn', 'Ghost')}</Button>
                  <Button variant="danger">{t('designSystem.dangerBtn', 'Danger')}</Button>
                  <Button variant="warning">{t('common.status', 'Status')}</Button>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <Button size="sm">{t('designSystem.smallBtn', 'Small')}</Button>
                  <Button size="md">{t('designSystem.mediumBtn', 'Medium')}</Button>
                  <Button size="lg">{t('designSystem.largeBtn', 'Large')}</Button>
                  <Button isLoading>{t('designSystem.loadingBtn', 'Loading')}</Button>
                  <Button disabled>{t('designSystem.disabledBtn', 'Disabled')}</Button>
                </div>
              </CardContent>
            </Card>
          </section>

          {/* 4. Form Controls */}
          <section className="space-y-4">
            <h2 className="text-xl font-bold text-text-primary">
              {t('designSystem.inputsTitle', 'Form Controls')}
            </h2>
            <Card>
              <CardContent className="pt-6 grid grid-cols-1 md:grid-cols-2 gap-6">
                <Input
                  label={t('designSystem.emailLabel', 'Email Address')}
                  type="email"
                  placeholder={t('designSystem.emailPlaceholder', 'traveler@laketana.et')}
                  helperText={t(
                    'designSystem.emailHelper',
                    'We will send your booking confirmation here.'
                  )}
                  required
                />
                <Input
                  label={t('designSystem.passwordLabel', 'Password')}
                  type="password"
                  placeholder={t('designSystem.passwordPlaceholder', 'Enter password')}
                  error={t(
                    'designSystem.passwordError',
                    'Password must be at least 8 characters.'
                  )}
                  defaultValue="1234"
                />
                <Select
                  label={t('designSystem.selectLabel', 'Tour Category')}
                  placeholder={t('designSystem.selectPlaceholder', 'Choose a category')}
                  value={selectedCategory}
                  onChange={(e) => setSelectedCategory(e.target.value)}
                  options={[
                    { value: 'monasteries', label: t('designSystem.selectOption1', 'Island Monasteries') },
                    { value: 'boats', label: t('designSystem.selectOption2', 'Boat Excursions') },
                    { value: 'ecolodges', label: t('designSystem.selectOption3', 'Eco-Lodges') },
                  ]}
                />
                <Textarea
                  label={t('designSystem.textareaLabel', 'Special Requests')}
                  placeholder={t(
                    'designSystem.textareaPlaceholder',
                    'Dietary needs, accessibility, or language preferences...'
                  )}
                  rows={3}
                />
              </CardContent>
            </Card>
          </section>

          {/* 5. Badges & Chips */}
          <section className="space-y-4">
            <h2 className="text-xl font-bold text-text-primary">
              {t('designSystem.badgesTitle', 'Badges & Chips')}
            </h2>
            <Card>
              <CardContent className="pt-6 flex flex-wrap items-center gap-3">
                <Badge variant="status" dot>
                  {t('designSystem.statusBadge', 'Confirmed')}
                </Badge>
                <Badge variant="eco-badge" dot>
                  {t('designSystem.ecoBadge', 'Eco-Certified')}
                </Badge>
                <Badge variant="primary">{t('common.lakeTana', 'Lake Tana')}</Badge>
                <Badge variant="secondary">{t('common.ecoTourism', 'Eco-Tourism')}</Badge>
                <Badge variant="warning">{t('common.status', 'Status')}</Badge>
                <Badge variant="danger">{t('designSystem.dangerBtn', 'Danger')}</Badge>
                <Badge variant="outline">{t('common.verified', 'Verified Operator')}</Badge>
                {showChip && (
                  <Chip variant="eco-badge" onRemove={() => setShowChip(false)}>
                    {t('designSystem.chipRemovable', 'UNESCO Biosphere')}
                  </Chip>
                )}
              </CardContent>
            </Card>
          </section>

          {/* 6. Cards & RatingStars */}
          <section className="space-y-4">
            <h2 className="text-xl font-bold text-text-primary">
              {t('designSystem.cardsTitle', 'Cards & Rating Stars')}
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <Card hoverable>
                <CardHeader>
                  <div className="flex items-center justify-between gap-2">
                    <Badge variant="eco-badge" size="sm" dot>
                      {t('designSystem.ecoBadge', 'Eco-Certified')}
                    </Badge>
                    <RatingStars rating={4.8} showValue reviewCount={124} size="sm" />
                  </div>
                  <CardTitle>{t('designSystem.cardTitle', 'Zege Peninsula Monastery Tour')}</CardTitle>
                  <CardDescription>
                    {t(
                      'designSystem.cardDesc',
                      'Guided wooden boat excursion with a certified local historian.'
                    )}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <p className="text-sm text-text-secondary">
                    {t(
                      'designSystem.cardBody',
                      'Includes round-trip boat transport, monastery entrance guidance, and zero-plastic refreshments.'
                    )}
                  </p>
                </CardContent>
                <CardFooter>
                  <span className="font-bold text-lake dark:text-lake-light">
                    {t('designSystem.cardFooter', '1,250 ETB')}
                  </span>
                  <Button size="sm">{t('common.bookNow', 'Book Now')}</Button>
                </CardFooter>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>{t('common.rating', 'Rating')}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <RatingStars rating={4.5} showValue reviewCount={42} />
                  <RatingStars
                    rating={interactiveRating}
                    onChange={setInteractiveRating}
                    size="lg"
                  />
                </CardContent>
              </Card>
            </div>
          </section>

          {/* 7. Feedback, States & Loaders */}
          <section className="space-y-4">
            <h2 className="text-xl font-bold text-text-primary">
              {t('designSystem.feedbackTitle', 'Feedback, States & Loaders')}
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {showDismissibleAlert && (
                <Alert
                  variant="info"
                  title={t('designSystem.alertInfoTitle', 'Lake Tana Advisory')}
                  onDismiss={() => setShowDismissibleAlert(false)}
                >
                  {t(
                    'designSystem.alertInfoBody',
                    'Morning boat departures begin at 07:30 AM from Bahir Dar pier.'
                  )}
                </Alert>
              )}
              <Alert
                variant="success"
                title={t('designSystem.alertSuccessTitle', 'Booking Confirmed')}
              >
                {t(
                  'designSystem.alertSuccessBody',
                  'Your eco-certified boat reservation is ready.'
                )}
              </Alert>
              <Alert
                variant="warning"
                title={t('designSystem.alertWarningTitle', 'Weather Notice')}
              >
                {t(
                  'designSystem.alertWarningBody',
                  'Light afternoon winds expected near Dek Island.'
                )}
              </Alert>
              <Alert
                variant="danger"
                title={t('designSystem.alertDangerTitle', 'Payment Failed')}
              >
                {t(
                  'designSystem.alertDangerBody',
                  'Unable to verify transaction. Please try again.'
                )}
              </Alert>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <EmptyState
                title={t('designSystem.emptyTitle', 'No Excursions Found')}
                description={t(
                  'designSystem.emptyDesc',
                  'Try adjusting your filters or selecting a different date.'
                )}
                action={<Button size="sm">{t('common.viewAll', 'View All')}</Button>}
              />
              <ErrorState onRetry={() => undefined} />
            </div>

            <Card>
              <CardContent className="pt-6 flex flex-wrap items-center gap-6">
                <Spinner size="sm" variant="primary" />
                <Spinner size="md" variant="secondary" />
                <Spinner size="lg" variant="accent" />
                <div className="flex-1 min-w-[200px] space-y-2">
                  <Skeleton variant="text" />
                  <Skeleton variant="text" className="w-2/3" />
                  <Skeleton variant="card" className="h-16" />
                </div>
              </CardContent>
            </Card>
          </section>

          {/* Public Service Components */}
          <section className="space-y-6 pb-16">
            <SectionHeader
              title={t('servicesComponents.designSystemSectionTitle', 'Public Service Components')}
              subtitle={t(
                'servicesComponents.designSystemSectionDesc',
                'Reusable mobile-first components for Home, Explore, and Service Detail.'
              )}
              actionLabel={t('common.viewAll', 'View All')}
              actionHref="/explore"
            />

            <div className="flex flex-wrap gap-3">
              <EcoBadgeChip name={t('servicesComponents.ecoCertified', 'Eco Certified')} tier="gold" />
              <EcoBadgeChip tier="silver" />
              <EcoBadgeChip tier="platinum" size="md" />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <CategoryTile name="Boat Tours" slug="boat-tours" count={12} isActive />
              <CategoryTile name="Island Monasteries" slug="monasteries" count={8} />
            </div>

            <div className="space-y-4">
              <SearchBar variant="hero" categories={[{ name: 'Boat Tours', slug: 'boat-tours' }]} />
              <SearchBar variant="compact" />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-6 items-start">
              <FilterPanel
                value={filterState}
                onChange={setFilterState}
                categories={[{ name: 'Boat Tours', slug: 'boat-tours' }, { name: 'Eco-Lodges', slug: 'eco-lodges' }]}
              />
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <ServiceCard
                  service={{
                    _id: 'demo-svc-1',
                    slug: 'zege-monastery-eco-boat',
                    title: 'Zege Peninsula & Ura Kidane Mihret Boat Tour',
                    category: 'Boat Tours',
                    location: 'Bahir Dar Pier',
                    rating: 4.8,
                    reviewCount: 24,
                    price: 1500,
                    currency: 'ETB',
                    ecoFriendly: true,
                    images: [{ url: '/images/LakeTana.jpg', caption: 'Lake Tana Boat' }],
                  }}
                />
                <ServiceCardSkeleton />
              </div>
            </div>

            <div className="max-w-2xl">
              <ImageGallery
                title="Lake Tana Gallery"
                images={[
                  { url: '/images/LakeTana.jpg', caption: 'Lake Tana' },
                  { url: '/images/fixedbgforhomepage.jpg', caption: 'Zege Peninsula' },
                ]}
              />
            </div>

            <StickyBookBar
              price={1500}
              currency="ETB"
              onBookNow={() => undefined}
            />
          </section>
        </div>
      </div>
    </>
  )
}
