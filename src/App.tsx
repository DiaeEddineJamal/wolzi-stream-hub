import React, { lazy, Suspense } from "react";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate, useSearchParams } from "react-router-dom";
import { AuthProvider } from "@/contexts/AuthContext";
import { Analytics } from "@vercel/analytics/react";
import ProtectedRoute from "@/components/auth/ProtectedRoute";
import ErrorBoundary from "@/components/layout/ErrorBoundary";
import { AppShell } from "@/layouts/MainLayout";
import LoadingState from "@/components/primitives/LoadingState";
import tmdbApi, { getPosterUrl, getBackdropUrl } from "./integrations/api/tmdb";
import axios from 'axios';
import { genreNamesFromIds } from '@/constants/tmdb-genres';

// Route-level code splitting: each page loads on first visit.
const Index = lazy(() => import("./pages/Index"));
const Auth = lazy(() => import("./pages/Auth"));
const Profile = lazy(() => import("./pages/Profile"));
const NotFound = lazy(() => import("./pages/NotFound"));
const MediaDetail = lazy(() => import("./pages/MediaDetail"));
const Movies = lazy(() => import("./pages/Movies"));
const TVSeries = lazy(() => import("./pages/TVSeries"));
const Anime = lazy(() => import("./pages/Anime"));
const WatchHistory = lazy(() => import("./pages/WatchHistory"));
const SearchResults = lazy(() => import("./pages/SearchResults"));
const WatchNew = lazy(() => import("./pages/WatchNew"));
const Addons = lazy(() => import("./pages/Addons"));
const AddonDetail = lazy(() => import("./pages/AddonDetail"));
const Library = lazy(() => import("./pages/Library"));
const ViewAllPage = lazy(() => import("./pages/ViewAllPage"));
const PrivacyPolicy = lazy(() => import("./pages/PrivacyPolicy"));
const TermsOfService = lazy(() => import("./pages/TermsOfService"));
const Contact = lazy(() => import("./pages/Contact"));
const About = lazy(() => import("./pages/About"));
const Help = lazy(() => import("./pages/Help"));
const LegalDisclaimer = lazy(() => import("./pages/LegalDisclaimer"));
const Platform = lazy(() => import("./pages/Platform"));

const queryClient = new QueryClient({defaultOptions:{queries:{staleTime:120000,retry:1,refetchOnWindowFocus:false}}});

// Create a TMDB API client for anime queries
const TMDB_API_KEY = import.meta.env.VITE_TMDB_API_KEY;
const animeApi = axios.create({
  baseURL: import.meta.env.VITE_TMDB_BASE_URL || 'https://api.themoviedb.org/3',
  params: {
    api_key: TMDB_API_KEY,
  },
});

// Define MediaItem interface to match what's used in ViewAllPage
interface MediaItem {
  id: string;
  title: string;
  posterUrl: string;
  backdropUrl?: string;
  rating?: number;
  year?: string;
  mediaType: 'movie' | 'tv' | 'anime';
  overview?: string;
  genres?: string[];
  voteCount?: number;
}

// --- Mappers ---
const tmdbMovieToMediaItem = (movie: any): MediaItem => ({
  id: movie.id.toString(),
  title: movie.title,
  posterUrl: getPosterUrl(movie.poster_path) || "https://via.placeholder.com/500x750?text=No+Image",
  backdropUrl: movie.backdrop_path ? getBackdropUrl(movie.backdrop_path, "w780") || undefined : undefined,
  rating: movie.vote_average,
  year: (movie.release_date || "").substring(0, 4),
  mediaType: 'movie',
  overview: movie.overview,
  genres: genreNamesFromIds(movie.genre_ids, 4),
  voteCount: movie.vote_count,
});

const tmdbTvShowToMediaItem = (tvShow: any): MediaItem => ({
  id: tvShow.id.toString(),
  title: tvShow.name,
  posterUrl: getPosterUrl(tvShow.poster_path) || "https://via.placeholder.com/500x750?text=No+Image",
  backdropUrl: tvShow.backdrop_path ? getBackdropUrl(tvShow.backdrop_path, "w780") || undefined : undefined,
  rating: tvShow.vote_average,
  year: (tvShow.first_air_date || "").substring(0, 4),
  mediaType: 'tv',
  overview: tvShow.overview,
  genres: genreNamesFromIds(tvShow.genre_ids, 4),
  voteCount: tvShow.vote_count,
});

const tmdbAnimeToMediaItem = (tvShow: any): MediaItem => ({
  ...tmdbTvShowToMediaItem(tvShow),
  mediaType: 'anime',
});

const tmdbTrendingToMediaItem = (item: any): MediaItem | null => {
  const mediaType = item.media_type;
  if (mediaType === 'movie') {
    return tmdbMovieToMediaItem(item);
  } else if (mediaType === 'tv') {
    return tmdbTvShowToMediaItem(item);
  }
  return null;
};

// --- Fetch Data Functions ---
const fetchPopularMoviesPage = async (page: number) => {
  const { data } = await tmdbApi.getPopularMovies(page);
  return {
    items: data.results.map(tmdbMovieToMediaItem),
    totalPages: data.total_pages,
    totalResults: data.total_results,
  };
};

const fetchNowPlayingMoviesPage = async (page:number) => {
  const {data}=await tmdbApi.getNowPlayingMovies(page);
  return {items:data.results.map(tmdbMovieToMediaItem),totalPages:data.total_pages,totalResults:data.total_results};
};

const fetchTopRatedMoviesPage = async (page: number) => {
  const { data } = await tmdbApi.getTopRatedMovies(page);
  return {
    items: data.results.map(tmdbMovieToMediaItem),
    totalPages: data.total_pages,
    totalResults: data.total_results,
  };
};

const fetchUpcomingMoviesPage = async (page: number) => {
  const { data } = await tmdbApi.getUpcomingMovies(page);
  return {
    items: data.results.map(tmdbMovieToMediaItem),
    totalPages: data.total_pages,
    totalResults: data.total_results,
  };
};

const fetchPopularTVShowsPage = async (page: number) => {
  const { data } = await tmdbApi.getPopularTVShows(page);
  return {
    items: data.results.map(tmdbTvShowToMediaItem),
    totalPages: data.total_pages,
    totalResults: data.total_results,
  };
};

const fetchTopRatedTVShowsPage = async (page: number) => {
  const { data } = await tmdbApi.getTopRatedTVShows(page);
  return {
    items: data.results.map(tmdbTvShowToMediaItem),
    totalPages: data.total_pages,
    totalResults: data.total_results,
  };
};

const fetchTrendingAllPage = async (page: number) => {
  const { data } = await tmdbApi.getTrending('day', page);
  const items = data.results.map(tmdbTrendingToMediaItem).filter((item: MediaItem | null): item is MediaItem => item !== null);
  return {
    items: items,
    totalPages: data.total_pages,
    totalResults: data.total_results,
  };
};

const fetchPopularAnimePage = async (page: number) => {
  const { data } = await animeApi.get('/discover/tv', { 
    params: { 
      with_genres: '16', // Animation genre
      with_original_language: 'ja', // Japanese language
      sort_by: 'popularity.desc',
      page
    } 
  });
  
  return {
    items: data.results.map(tmdbAnimeToMediaItem),
    totalPages: data.total_pages,
    totalResults: data.total_results,
  };
};

const fetchTopRatedAnimePage = async (page: number) => {
  const { data } = await animeApi.get('/discover/tv', { 
    params: { 
      with_genres: '16', // Animation genre
      with_original_language: 'ja', // Japanese language
      sort_by: 'vote_average.desc',
      'vote_count.gte': 100, // Ensure we get anime with significant votes
      page
    } 
  });
  
  return {
    items: data.results.map(tmdbAnimeToMediaItem),
    totalPages: data.total_pages,
    totalResults: data.total_results,
  };
};

const fetchOnAirAnimePage = async (page: number) => {
  const { data } = await animeApi.get('/discover/tv', { 
    params: { 
      with_genres: '16', // Animation genre
      with_original_language: 'ja', // Japanese language
      with_status: 'Returning Series', // Currently airing
      sort_by: 'first_air_date.desc', // Sort by newest first
      'air_date.gte': new Date().toISOString().split('T')[0], // Current or future air date
      page
    } 
  });
  
  return {
    items: data.results.map(tmdbAnimeToMediaItem),
    totalPages: data.total_pages,
    totalResults: data.total_results,
  };
};

const fetchSearchResultsPage = async (page: number, query: string, type: string) => {
  console.log(`Fetching search results page ${page} for type ${type}, query: ${query}`);
  try {
    if (!query.trim()) {
      console.error('Empty query provided to fetchSearchResultsPage');
      return {
        items: [],
        totalPages: 0,
        totalResults: 0,
      };
    }
    
    if (type === 'movie' || type === 'tv') {
      const { data } = await tmdbApi.searchByType(type, query, page);
      return {
        items: data.results.map(type === 'movie' ? tmdbMovieToMediaItem : tmdbTvShowToMediaItem),
        totalPages: data.total_pages || 1,
        totalResults: data.total_results || 0,
      };
    } else if (type === 'anime') {
      // For anime search, use TMDB's TV search with anime filters
      const { data } = await tmdbApi.searchByType('tv', query, page);
      // Filter results to only include Japanese animation
      const animeResults = data.results.filter((item: any) => {
        // Check if it has the animation genre (16)
        const hasAnimationGenre = item.genre_ids?.includes(16);
        // Check if it's Japanese (can expand this check if needed)
        const isJapanese = item.original_language === 'ja';
        return hasAnimationGenre && isJapanese;
      });
      
      return {
        items: animeResults.map(tmdbAnimeToMediaItem),
        totalPages: data.total_pages || 1,
        totalResults: animeResults.length, // Use filtered length
      };
    }
    
    // Fallback for multi-search
    console.log('Using multi-search fallback');
    const { data } = await tmdbApi.searchMulti(query, page);
    const items = data.results
      .filter((item: any) => ['movie', 'tv'].includes(item.media_type))
      .map((item: any) => item.media_type === 'movie' ? tmdbMovieToMediaItem(item) : tmdbTvShowToMediaItem(item));
    
    return {
      items,
      totalPages: data.total_pages || 1,
      totalResults: data.total_results || 0,
    };
  } catch (error) {
    console.error('Error in fetchSearchResultsPage:', error);
    // Return empty data on error
    return {
      items: [],
      totalPages: 1,
      totalResults: 0,
    };
  }
};

// Reads the query on every navigation (not once at startup) and keys the page so results don't mix.
function SearchViewAll() {
  const [params] = useSearchParams();
  const query = params.get('query') || '';
  const type = params.get('type') || 'all';
  const typeLabel = type === 'movie' ? 'Movies' : type === 'tv' ? 'TV Series' : type === 'anime' ? 'Anime' : 'Results';
  return <ViewAllPage key={type + ':' + query} title={`Search ${typeLabel}: "${query}"`} fetchDataFunction={(page) => fetchSearchResultsPage(page, query, type)} />;
}

const App = () => {
  return (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <AuthProvider>
        <Sonner />
        {/* Navigations run in a transition: the current page stays until the next one is ready. */}
        <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <ErrorBoundary>
          <Routes>
          <Route element={<AppShell />}>
            <Route path="/" element={<Index />} />
            <Route path="/auth" element={<Auth />} />
            <Route path="/profile" element={
              <ProtectedRoute>
                <Profile />
              </ProtectedRoute>
            } />
            <Route path="/movies" element={<Movies />} />
            <Route path="/tv-series" element={<TVSeries />} />
            <Route path="/anime" element={<Anime />} />
            <Route path="/library" element={<Library />} />
            <Route path="/addons" element={<Addons />} />
            <Route path="/addons/:addonId/:type/:id" element={<AddonDetail />} />
            
            {/* Media detail routes */}
            <Route path="/movie/:id" element={<MediaDetail />} />
            <Route path="/tv/:id" element={<MediaDetail />} />
            <Route path="/anime/:id" element={<MediaDetail />} />
            
            {/* Add explicit routes for season/episode parameters */}
            <Route path="/tv/:id/season/:seasonNumber" element={<MediaDetail />} />
            <Route path="/tv/:id/season/:seasonNumber/episode/:episodeNumber" element={<MediaDetail />} />
            <Route path="/anime/:id/episode/:episodeNumber" element={<MediaDetail />} />
            
            {/* Watch routes */}
            <Route path="/watch/movie/:id" element={<WatchNew />} />
            <Route path="/watch/tv/:id/:season/:episode" element={<WatchNew />} />
            <Route path="/watch/anime/:id/:episode" element={<WatchNew />} />
            
            {/* Protected routes */}
            {/* Guests keep history on this device, so the page is open to them too. */}
            <Route path="/watch-history" element={<WatchHistory />} />
            
            {/* Search */}
            <Route path="/search" element={<SearchResults />} />

            {/* Legal & Info Pages */}
            <Route path="/privacy" element={<PrivacyPolicy />} />
            <Route path="/terms" element={<TermsOfService />} />
            <Route path="/legal" element={<LegalDisclaimer />} />
            <Route path="/contact" element={<Contact />} />
            <Route path="/about" element={<About />} />
            <Route path="/help" element={<Help />} />
            <Route path="/platform" element={<Platform />} />

            {/* View All Routes */}
            <Route 
              path="/trending/all"
              element={<ViewAllPage title="Trending Today" fetchDataFunction={fetchTrendingAllPage} />}
            />
            <Route 
              path="/movies/popular" 
              element={<ViewAllPage title="Popular Movies" fetchDataFunction={fetchPopularMoviesPage} />} 
            />
            <Route path="/movies/now-playing" element={<ViewAllPage title="In cinemas" fetchDataFunction={fetchNowPlayingMoviesPage}/>}/>
            <Route 
              path="/movies/top-rated" 
              element={<ViewAllPage title="Top Rated Movies" fetchDataFunction={fetchTopRatedMoviesPage} />} 
            />
            <Route 
              path="/movies/upcoming" 
              element={<ViewAllPage title="Upcoming Movies" fetchDataFunction={fetchUpcomingMoviesPage} />} 
            />
            <Route 
              path="/tv/popular" 
              element={<ViewAllPage title="Popular TV Series" fetchDataFunction={fetchPopularTVShowsPage} />} 
            />
            <Route 
              path="/tv/top-rated" 
              element={<ViewAllPage title="Top Rated TV Series" fetchDataFunction={fetchTopRatedTVShowsPage} />} 
            />
            <Route 
              path="/view-all/anime/popular" 
              element={<ViewAllPage title="Popular Anime" fetchDataFunction={fetchPopularAnimePage} />} 
            />
            <Route 
              path="/view-all/anime/top-rated" 
              element={<ViewAllPage title="Top Rated Anime" fetchDataFunction={fetchTopRatedAnimePage} />} 
            />
            <Route 
              path="/view-all/anime/on-air" 
              element={<ViewAllPage title="Currently Airing Anime" fetchDataFunction={fetchOnAirAnimePage} />} 
            />
            
            {/* View All Search Results */}
            <Route path="/view-all" element={<SearchViewAll />} />
            <Route path="/tv" element={<Navigate to="/tv-series" replace />} />
            
            {/* 404 */}
            <Route path="*" element={<NotFound />} />
          </Route>
          </Routes>
          </ErrorBoundary>
        </BrowserRouter>
        {/* Vercel Analytics only exists on Vercel; elsewhere its script would 404. */}
        {window.location.hostname.endsWith('.vercel.app') && <Analytics />}
      </AuthProvider>
    </TooltipProvider>
  </QueryClientProvider>
);
};

export default App;
