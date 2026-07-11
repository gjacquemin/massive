#!/bin/bash
cd "$(dirname "$0")"
SCRIPTPATH="/Users/gjacquemin/Documents/Bricolages/Scripts/massive"
RUNPATH="$1"

node "$SCRIPTPATH/massive.js" --video --trash --trim "?:0" "$RUNPATH"