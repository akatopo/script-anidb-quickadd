#!/bin/bash

curl -A script_anidb_quickadd --compressed https://anidb.net/api/anime-titles.xml.gz | gzip -dc > animetitles.xml