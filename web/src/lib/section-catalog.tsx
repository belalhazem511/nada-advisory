import type {ReactNode} from 'react';
import type {SectionType} from '@/shared/constants/sections';
import {homeEntrance} from '@/features/home/sections/entrance';
import {homeCuratedGallery} from '@/features/home/sections/curated-gallery';
import {homeAboutGlass} from '@/features/home/sections/about-glass';
import {homeArtWall} from '@/features/home/sections/art-wall';
import {homeServiceRooms} from '@/features/home/sections/service-rooms';
import {homeArtworkWalk} from '@/features/home/sections/artwork-walk';
import {homeTourInvitation} from '@/features/home/sections/tour-invitation';
import {homeReviewsContact} from '@/features/home/sections/reviews-contact';
import {aboutHero} from '@/features/about/sections/hero';
import {aboutPhilosophy} from '@/features/about/sections/philosophy';
import {aboutStory} from '@/features/about/sections/story';
import {aboutImmersiveArt} from '@/features/about/sections/immersive-art';
import {aboutClosing} from '@/features/about/sections/closing';
import {servicesHero} from '@/features/services/sections/hero';
import {servicesNavigation} from '@/features/services/sections/navigation';
import {servicesDetails} from '@/features/services/sections/details';
import {servicesClosing} from '@/features/services/sections/closing';
import {artPerspectivesHero} from '@/features/art-perspectives/sections/hero';
import {artPerspectivesAreasOfInterest} from '@/features/art-perspectives/sections/areas-of-interest';
import {artPerspectivesCollection} from '@/features/art-perspectives/sections/collection';
import {artPerspectivesClosing} from '@/features/art-perspectives/sections/closing';
import {toursHero} from '@/features/private-gallery-tours/sections/hero';
import {toursStory} from '@/features/private-gallery-tours/sections/story';
import {toursBookingForm} from '@/features/private-gallery-tours/sections/booking-form';
import {toursTestimonials} from '@/features/private-gallery-tours/sections/testimonials';
import {toursClosing} from '@/features/private-gallery-tours/sections/closing';
import {contactForm} from '@/features/contact/sections/contact-form';
export function sectionCatalog():{type:SectionType;label:string;node:ReactNode}[]{return [{type:"home-1",label:"Entrance",node:homeEntrance()},
{type:"home-2",label:"Curated gallery",node:homeCuratedGallery()},
{type:"home-3",label:"About glass",node:homeAboutGlass()},
{type:"home-4",label:"Art wall",node:homeArtWall()},
{type:"home-5",label:"Service rooms",node:homeServiceRooms()},
{type:"home-6",label:"Artwork walk",node:homeArtworkWalk()},
{type:"home-7",label:"Tour invitation",node:homeTourInvitation()},
{type:"home-8",label:"Reviews and contact",node:homeReviewsContact()},
{type:"about-1",label:"About hero",node:aboutHero()},
{type:"about-2",label:"Philosophy",node:aboutPhilosophy()},
{type:"about-3",label:"About story",node:aboutStory()},
{type:"about-4",label:"Immersive art",node:aboutImmersiveArt()},
{type:"about-5",label:"About closing",node:aboutClosing()},
{type:"services-1",label:"Services hero",node:servicesHero()},
{type:"services-2",label:"Service navigation",node:servicesNavigation()},
{type:"services-3",label:"Service details",node:servicesDetails()},
{type:"services-4",label:"Services closing",node:servicesClosing()},
{type:"art-perspectives-1",label:"Art hero",node:artPerspectivesHero()},
{type:"art-perspectives-2",label:"Areas of interest",node:artPerspectivesAreasOfInterest()},
{type:"art-perspectives-3",label:"Art collection",node:artPerspectivesCollection()},
{type:"art-perspectives-4",label:"Art closing",node:artPerspectivesClosing()},
{type:"private-gallery-tours-1",label:"Tour hero",node:toursHero()},
{type:"private-gallery-tours-2",label:"Tour story",node:toursStory()},
{type:"private-gallery-tours-3",label:"Booking form",node:toursBookingForm()},
{type:"private-gallery-tours-4",label:"Testimonials",node:toursTestimonials()},
{type:"private-gallery-tours-5",label:"Tour closing",node:toursClosing()},
{type:"contact-1",label:"Contact form",node:contactForm()}];}
